import { createHmac, timingSafeEqual } from "node:crypto";
import { CalendarConnectTokenError } from "./calendar.errors.js";

export const DEFAULT_CALENDAR_CONNECT_TTL_SECONDS = 72 * 60 * 60;

export interface CalendarConnectTokenPayload {
  tenantId: string;
  slug: string;
  purpose: "calendar_connect";
  exp: number;
}

export function signCalendarConnectToken(params: {
  tenantId: string;
  slug: string;
  secret: string;
  ttlSeconds?: number;
  nowSeconds?: number;
}): { token: string; expiresAt: Date } {
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? DEFAULT_CALENDAR_CONNECT_TTL_SECONDS;
  const exp = now + ttl;

  const payload: CalendarConnectTokenPayload = {
    tenantId: params.tenantId,
    slug: params.slug,
    purpose: "calendar_connect",
    exp
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", params.secret)
    .update(encoded)
    .digest("base64url");

  return {
    token: `${encoded}.${signature}`,
    expiresAt: new Date(exp * 1000)
  };
}

export function verifyCalendarConnectToken(
  token: string,
  expectedSlug: string,
  secret: string,
  nowSeconds?: number
): CalendarConnectTokenPayload {
  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new CalendarConnectTokenError();
  }

  const [encoded, providedSig] = parts;
  const expectedSig = createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");

  const bufA = Buffer.from(providedSig, "utf8");
  const bufB = Buffer.from(expectedSig, "utf8");
  if (bufA.length !== bufB.length || !timingSafeEqual(bufA, bufB)) {
    throw new CalendarConnectTokenError();
  }

  let parsed: Partial<CalendarConnectTokenPayload>;
  try {
    parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<CalendarConnectTokenPayload>;
  } catch {
    throw new CalendarConnectTokenError();
  }

  const now = nowSeconds ?? Math.floor(Date.now() / 1000);
  if (
    typeof parsed.tenantId !== "string" ||
    parsed.tenantId.length === 0 ||
    typeof parsed.slug !== "string" ||
    parsed.slug !== expectedSlug ||
    parsed.purpose !== "calendar_connect" ||
    typeof parsed.exp !== "number" ||
    parsed.exp <= now
  ) {
    throw new CalendarConnectTokenError();
  }

  return {
    tenantId: parsed.tenantId,
    slug: parsed.slug,
    purpose: "calendar_connect",
    exp: parsed.exp
  };
}
