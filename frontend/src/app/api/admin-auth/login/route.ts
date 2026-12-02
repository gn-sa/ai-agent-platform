import { NextResponse } from "next/server";
import {
  createAdminSessionToken,
  getAdminApiKey,
  getAdminSessionCookieOptions,
  verifyAdminCredential
} from "@/lib/admin-auth";

export async function POST(request: Request) {
  const expectedKey = getAdminApiKey();
  if (!expectedKey) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid JSON payload"
        }
      },
      { status: 400 }
    );
  }

  const apiKey =
    body && typeof body === "object" && "apiKey" in body && typeof body.apiKey === "string"
      ? body.apiKey
      : "";

  if (apiKey.trim().length === 0) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "API key is required"
        }
      },
      { status: 400 }
    );
  }

  if (!verifyAdminCredential(apiKey, expectedKey)) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Invalid admin credentials"
        }
      },
      { status: 401 }
    );
  }

  const token = createAdminSessionToken();
  const cookieOptions = getAdminSessionCookieOptions();
  const response = NextResponse.json({ authenticated: true }, { status: 200 });
  response.cookies.set(cookieOptions.name, token, cookieOptions);

  return response;
}
