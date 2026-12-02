import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "../../generated/prisma/client.js";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

export interface IpRateLimiter {
  consume(ip: string): Promise<RateLimitResult>;
}

export class RateLimitExceededError extends Error {
  constructor(public readonly retryAfterSeconds?: number) {
    super("Too many requests");
    this.name = "RateLimitExceededError";
  }
}

export interface RateLimiterOptions {
  maxRequests: number;
  windowSeconds: number;
  now?: () => number;
}

function getWindowBounds(nowMs: number, windowSeconds: number) {
  const windowMs = windowSeconds * 1000;
  const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((windowStartMs + windowMs - nowMs) / 1000)
  );
  return {
    windowStartMs,
    windowStart: new Date(windowStartMs),
    retryAfterSeconds
  };
}

export class InMemoryIpRateLimiter implements IpRateLimiter {
  private readonly buckets = new Map<string, { windowStartMs: number; count: number }>();
  private readonly now: () => number;

  constructor(private readonly options: RateLimiterOptions) {
    this.now = options.now ?? (() => Date.now());
  }

  async consume(ip: string): Promise<RateLimitResult> {
    const { windowStartMs, retryAfterSeconds } = getWindowBounds(
      this.now(),
      this.options.windowSeconds
    );
    const existing = this.buckets.get(ip);

    if (!existing || existing.windowStartMs !== windowStartMs) {
      this.buckets.set(ip, { windowStartMs, count: 1 });
      return { allowed: true };
    }

    if (existing.count >= this.options.maxRequests) {
      return { allowed: false, retryAfterSeconds };
    }

    existing.count += 1;
    return { allowed: true };
  }
}

export class PrismaIpRateLimiter implements IpRateLimiter {
  private readonly now: () => number;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly options: RateLimiterOptions
  ) {
    this.now = options.now ?? (() => Date.now());
  }

  async consume(ip: string): Promise<RateLimitResult> {
    const { windowStart, retryAfterSeconds } = getWindowBounds(
      this.now(),
      this.options.windowSeconds
    );

    const rows = await this.prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "ip_rate_limit_windows" ("id", "ip", "windowStart", "count", "updatedAt")
      VALUES (${randomUUID()}, ${ip}, ${windowStart}, 1, NOW())
      ON CONFLICT ("ip", "windowStart")
      DO UPDATE SET
        "count" = "ip_rate_limit_windows"."count" + 1,
        "updatedAt" = NOW()
      WHERE "ip_rate_limit_windows"."count" < ${this.options.maxRequests}
      RETURNING "count"
    `;

    if (rows.length === 0) {
      return { allowed: false, retryAfterSeconds };
    }

    return { allowed: true };
  }
}

export function registerChatRateLimitHook(
  chatApp: FastifyInstance,
  rateLimiter: IpRateLimiter
): void {
  chatApp.addHook("onRequest", async (request) => {
    const result = await rateLimiter.consume(request.ip);
    if (!result.allowed) {
      throw new RateLimitExceededError(result.retryAfterSeconds);
    }
  });
}
