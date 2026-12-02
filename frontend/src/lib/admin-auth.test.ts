import { afterEach, describe, expect, it } from "vitest";
import {
  createAdminSessionToken,
  verifyAdminCredential,
  verifyAdminSessionToken
} from "./admin-auth";

describe("admin-auth helper", () => {
  const originalAdminKey = process.env.ADMIN_API_KEY;
  const originalSessionSecret = process.env.ADMIN_SESSION_SECRET;

  afterEach(() => {
    process.env.ADMIN_API_KEY = originalAdminKey;
    process.env.ADMIN_SESSION_SECRET = originalSessionSecret;
  });

  it("should generate a valid HMAC token that never contains ADMIN_API_KEY", () => {
    const adminKey = "super-secret-admin-key-2026";
    process.env.ADMIN_API_KEY = adminKey;
    delete process.env.ADMIN_SESSION_SECRET;

    const nowMs = 1_700_000_000_000;
    const token = createAdminSessionToken({ nowMs, ttlSeconds: 3600 });

    expect(token).not.toContain(adminKey);
    const [encodedPayload] = token.split(".");
    const decodedJson = Buffer.from(encodedPayload, "base64url").toString("utf8");
    expect(decodedJson).not.toContain(adminKey);
    expect(JSON.parse(decodedJson)).toEqual({
      role: "admin",
      iat: 1_700_000_000,
      exp: 1_700_003_600
    });

    const verified = verifyAdminSessionToken(token, { nowMs: nowMs + 10_000 });
    expect(verified).toEqual({
      role: "admin",
      iat: 1_700_000_000,
      exp: 1_700_003_600
    });
  });

  it("should reject tampered tokens", () => {
    process.env.ADMIN_API_KEY = "super-secret-admin-key-2026";
    const nowMs = 1_700_000_000_000;
    const token = createAdminSessionToken({ nowMs });
    const [payload, sig] = token.split(".");

    const tamperedPayload = Buffer.from(
      JSON.stringify({ role: "admin", iat: 1_700_000_000, exp: 1_900_000_000 }),
      "utf8"
    ).toString("base64url");

    expect(verifyAdminSessionToken(`${tamperedPayload}.${sig}`, { nowMs })).toBeNull();
    expect(verifyAdminSessionToken(`${payload}.tampered-signature`, { nowMs })).toBeNull();
    expect(verifyAdminSessionToken("malformed-token", { nowMs })).toBeNull();
  });

  it("should reject expired tokens", () => {
    process.env.ADMIN_API_KEY = "super-secret-admin-key-2026";
    const nowMs = 1_700_000_000_000;
    const token = createAdminSessionToken({ nowMs, ttlSeconds: 60 });

    expect(verifyAdminSessionToken(token, { nowMs: nowMs + 60_000 })).toBeNull();
    expect(verifyAdminSessionToken(token, { nowMs: nowMs + 120_000 })).toBeNull();
  });

  it("should compare credentials in constant time", () => {
    expect(verifyAdminCredential("my-secret-key", "my-secret-key")).toBe(true);
    expect(verifyAdminCredential("  my-secret-key  ", "my-secret-key")).toBe(true);
    expect(verifyAdminCredential("wrong", "my-secret-key")).toBe(false);
    expect(verifyAdminCredential("", "my-secret-key")).toBe(false);
    expect(verifyAdminCredential("my-secret-key", "")).toBe(false);
  });
});
