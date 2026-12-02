import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE_NAME,
  getAdminApiKey,
  getBackendApiUrl,
  verifyAdminSessionToken
} from "@/lib/admin-auth";

const ALLOWED_ADMIN_PREFIXES = new Set(["tenants", "tools", "models", "conversations"]);

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

function isSafePathSegments(segments: string[] | undefined): segments is string[] {
  if (!Array.isArray(segments) || segments.length === 0) {
    return false;
  }

  for (const segment of segments) {
    if (!segment || segment.trim().length === 0) {
      return false;
    }

    if (
      segment === "." ||
      segment === ".." ||
      segment.includes("/") ||
      segment.includes("\\") ||
      /%2e/i.test(segment) ||
      /%2f/i.test(segment) ||
      /%5c/i.test(segment)
    ) {
      return false;
    }

    try {
      const decoded = decodeURIComponent(segment);
      if (
        decoded === "." ||
        decoded === ".." ||
        decoded.includes("..") ||
        decoded.includes("/") ||
        decoded.includes("\\")
      ) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return ALLOWED_ADMIN_PREFIXES.has(segments[0]);
}

async function handleProxyRequest(
  request: Request,
  context: RouteContext,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"
) {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;

  if (!verifyAdminSessionToken(sessionToken)) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Admin session required"
        }
      },
      { status: 401 }
    );
  }

  const adminApiKey = getAdminApiKey();
  if (!adminApiKey) {
    return NextResponse.json(
      {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Admin authentication is not configured on the server"
        }
      },
      { status: 503 }
    );
  }

  const { path } = await context.params;
  if (!isSafePathSegments(path)) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid admin API path"
        }
      },
      { status: 400 }
    );
  }

  const targetUrl = new URL(`${getBackendApiUrl()}/api/admin/${path.join("/")}`);
  const incomingUrl = new URL(request.url);
  targetUrl.search = incomingUrl.search;

  const headers: Record<string, string> = {
    "x-admin-api-key": adminApiKey
  };

  let body: string | undefined;
  if (method === "POST" || method === "PATCH" || method === "PUT") {
    const rawBody = await request.text();
    if (rawBody.length > 0) {
      body = rawBody;
      headers["Content-Type"] = "application/json";
    }
  }

  let backendResponse: Response;
  try {
    backendResponse = await fetch(targetUrl.toString(), {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      cache: "no-store"
    });
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "BAD_GATEWAY",
          message: "Unable to reach backend service"
        }
      },
      { status: 502 }
    );
  }

  try {
    const payload = await backendResponse.json();
    return NextResponse.json(payload, { status: backendResponse.status });
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "BAD_GATEWAY",
          message: "Invalid response from backend service"
        }
      },
      { status: 502 }
    );
  }
}

export async function GET(request: Request, context: RouteContext) {
  return handleProxyRequest(request, context, "GET");
}

export async function POST(request: Request, context: RouteContext) {
  return handleProxyRequest(request, context, "POST");
}

export async function PATCH(request: Request, context: RouteContext) {
  return handleProxyRequest(request, context, "PATCH");
}

export async function PUT(request: Request, context: RouteContext) {
  return handleProxyRequest(request, context, "PUT");
}

export async function DELETE(request: Request, context: RouteContext) {
  return handleProxyRequest(request, context, "DELETE");
}
