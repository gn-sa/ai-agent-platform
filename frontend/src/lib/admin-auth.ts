import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_SESSION_COOKIE_NAME = "ai_agent_admin_session";
export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;
const ADMIN_SESSION_SECRET_SALT = "ai-agent-platform:admin-session-hmac-v1";

export interface AdminSessionPayload {
  role: "admin";
  iat: number;
  exp: number;
}

export function getAdminApiKey(): string | null {
  const key = process.env.ADMIN_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function getBackendApiUrl(): string {
  const raw =
    process.env.BACKEND_API_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_URL?.trim() ||
    "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export function getSessionSigningSecret(): string | null {
  const explicitSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (explicitSecret && explicitSecret.length > 0) {
    return explicitSecret;
  }

  const adminApiKey = getAdminApiKey();
  if (!adminApiKey) {
    return null;
  }

  return createHash("sha256")
    .update(`${ADMIN_SESSION_SECRET_SALT}:${adminApiKey}`)
    .digest("hex");
}

export function verifyAdminCredential(providedKey: string, expectedKey: string): boolean {
  const normalizedProvided = providedKey.trim();
  const normalizedExpected = expectedKey.trim();

  if (normalizedProvided.length === 0 || normalizedExpected.length === 0) {
    return false;
  }

  const providedDigest = createHash("sha256").update(normalizedProvided).digest();
  const expectedDigest = createHash("sha256").update(normalizedExpected).digest();

  return timingSafeEqual(providedDigest, expectedDigest);
}

export function createAdminSessionToken(options?: {
  nowMs?: number;
  ttlSeconds?: number;
  secret?: string;
}): string {
  const secret = options?.secret ?? getSessionSigningSecret();
  if (!secret) {
    throw new Error("Admin session signing secret is not configured");
  }

  const iat = Math.floor((options?.nowMs ?? Date.now()) / 1000);
  const exp = iat + (options?.ttlSeconds ?? ADMIN_SESSION_TTL_SECONDS);

  const payload: AdminSessionPayload = {
    role: "admin",
    iat,
    exp
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

  return `${encodedPayload}.${signature}`;
}

export function verifyAdminSessionToken(
  token: string | undefined | null,
  options?: { nowMs?: number; secret?: string }
): AdminSessionPayload | null {
  if (!token || typeof token !== "string") {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }

  const [encodedPayload, providedSignature] = parts;
  if (!encodedPayload || !providedSignature) {
    return null;
  }

  const secret = options?.secret ?? getSessionSigningSecret();
  if (!secret) {
    return null;
  }

  const expectedSignature = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSignature, "utf8");
  const expectedBuf = Buffer.from(expectedSignature, "utf8");

  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as Partial<AdminSessionPayload>;

    if (
      parsed.role !== "admin" ||
      typeof parsed.iat !== "number" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }

    const nowSeconds = Math.floor((options?.nowMs ?? Date.now()) / 1000);
    if (parsed.exp <= nowSeconds) {
      return null;
    }

    return {
      role: "admin",
      iat: parsed.iat,
      exp: parsed.exp
    };
  } catch {
    return null;
  }
}

export function getAdminSessionCookieOptions(maxAgeSeconds = ADMIN_SESSION_TTL_SECONDS) {
  return {
    name: ADMIN_SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: maxAgeSeconds
  };
}

export function getClearedAdminSessionCookieOptions() {
  return getAdminSessionCookieOptions(0);
}
