import { NextResponse } from "next/server";
import { getClearedAdminSessionCookieOptions } from "@/lib/admin-auth";

export async function POST() {
  const cookieOptions = getClearedAdminSessionCookieOptions();
  const response = NextResponse.json({ authenticated: false }, { status: 200 });
  response.cookies.set(cookieOptions.name, "", cookieOptions);

  return response;
}
