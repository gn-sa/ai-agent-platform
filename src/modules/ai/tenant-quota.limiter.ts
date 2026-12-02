import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { TenantConsumptionLimitError } from "./ai.errors.js";

export interface TenantQuotaLimiter {
  consume(tenantId: string): Promise<void>;
}

export interface TenantQuotaOptions {
  maxRequests: number;
  windowSeconds: number;
  now?: () => number;
}

function getWindowStart(nowMs: number, windowSeconds: number): Date {
  const windowMs = windowSeconds * 1000;
  const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
  return new Date(windowStartMs);
}

export class InMemoryTenantQuotaLimiter implements TenantQuotaLimiter {
  private readonly windows = new Map<string, { windowStartMs: number; count: number }>();
  private readonly now: () => number;

  constructor(private readonly options: TenantQuotaOptions) {
    this.now = options.now ?? (() => Date.now());
  }

  async consume(tenantId: string): Promise<void> {
    const windowMs = this.options.windowSeconds * 1000;
    const windowStartMs = Math.floor(this.now() / windowMs) * windowMs;
    const existing = this.windows.get(tenantId);

    if (!existing || existing.windowStartMs !== windowStartMs) {
      this.windows.set(tenantId, { windowStartMs, count: 1 });
      return;
    }

    if (existing.count >= this.options.maxRequests) {
      throw new TenantConsumptionLimitError(tenantId, this.options.maxRequests);
    }

    existing.count += 1;
  }
}

export class PrismaTenantQuotaLimiter implements TenantQuotaLimiter {
  private readonly now: () => number;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly options: TenantQuotaOptions
  ) {
    this.now = options.now ?? (() => Date.now());
  }

  async consume(tenantId: string): Promise<void> {
    const windowStart = getWindowStart(this.now(), this.options.windowSeconds);

    const rows = await this.prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "tenant_usage_windows" ("id", "tenantId", "windowStart", "count", "updatedAt")
      VALUES (${randomUUID()}, ${tenantId}, ${windowStart}, 1, NOW())
      ON CONFLICT ("tenantId", "windowStart")
      DO UPDATE SET
        "count" = "tenant_usage_windows"."count" + 1,
        "updatedAt" = NOW()
      WHERE "tenant_usage_windows"."count" < ${this.options.maxRequests}
      RETURNING "count"
    `;

    if (rows.length === 0) {
      throw new TenantConsumptionLimitError(tenantId, this.options.maxRequests);
    }
  }
}
