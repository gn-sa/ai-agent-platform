import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";

export class UnauthorizedError extends Error {
  constructor(message = "Unauthorized") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export function verifyAdminApiKey(providedKey: string, expectedKey: string): boolean {
  const normalizedProvided = providedKey.trim();
  const normalizedExpected = expectedKey.trim();

  if (normalizedProvided.length === 0 || normalizedExpected.length === 0) {
    return false;
  }

  const providedDigest = createHash("sha256").update(normalizedProvided).digest();
  const expectedDigest = createHash("sha256").update(normalizedExpected).digest();

  return timingSafeEqual(providedDigest, expectedDigest);
}

export function registerAdminAuthHook(
  adminApp: FastifyInstance,
  expectedApiKey: string | undefined
): void {
  const normalizedExpected = expectedApiKey?.trim() ?? "";

  adminApp.addHook("onRequest", async (request) => {
    if (normalizedExpected.length === 0) {
      throw new UnauthorizedError("Unauthorized");
    }

    const headerValue = request.headers["x-admin-api-key"];
    if (typeof headerValue !== "string") {
      throw new UnauthorizedError("Unauthorized");
    }

    if (!verifyAdminApiKey(headerValue, normalizedExpected)) {
      throw new UnauthorizedError("Unauthorized");
    }
  });
}
