import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_SESSION_COOKIE_NAME, createAdminSessionToken } from "@/lib/admin-auth";

const cookieStoreMock = {
  get: vi.fn<(name: string) => { value: string } | undefined>()
};

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => cookieStoreMock)
}));

import { POST as loginPost } from "./admin-auth/login/route";
import { POST as logoutPost } from "./admin-auth/logout/route";
import { GET as proxyGet, PATCH as proxyPatch, POST as proxyPost } from "./admin/[...path]/route";

describe("Admin BFF Route Handlers", () => {
  const originalAdminKey = process.env.ADMIN_API_KEY;
  const originalBackendUrl = process.env.BACKEND_API_URL;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    process.env.ADMIN_API_KEY = "server-admin-key-123";
    process.env.BACKEND_API_URL = "http://backend.internal:3000";
    cookieStoreMock.get.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    process.env.ADMIN_API_KEY = originalAdminKey;
    process.env.BACKEND_API_URL = originalBackendUrl;
    vi.unstubAllGlobals();
  });

  it("POST /api/admin-auth/login should set HttpOnly cookie on valid key, 401 on invalid, 503 when unconfigured", async () => {
    const okRes = await loginPost(
      new Request("http://localhost:3001/api/admin-auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: "server-admin-key-123" })
      })
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ authenticated: true });
    const setCookie = okRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${ADMIN_SESSION_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie).not.toContain("server-admin-key-123");

    const invalidRes = await loginPost(
      new Request("http://localhost:3001/api/admin-auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: "wrong-key" })
      })
    );
    expect(invalidRes.status).toBe(401);

    delete process.env.ADMIN_API_KEY;
    const unconfiguredRes = await loginPost(
      new Request("http://localhost:3001/api/admin-auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: "server-admin-key-123" })
      })
    );
    expect(unconfiguredRes.status).toBe(503);
  });

  it("POST /api/admin-auth/logout should clear the session cookie", async () => {
    const res = await logoutPost();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ authenticated: false });
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${ADMIN_SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("Max-Age=0");
  });

  it("BFF proxy should return 401 without valid session and 400 on path traversal or disallowed prefix", async () => {
    cookieStoreMock.get.mockReturnValue(undefined);
    const unauthRes = await proxyGet(
      new Request("http://localhost:3001/api/admin/tenants"),
      { params: Promise.resolve({ path: ["tenants"] }) }
    );
    expect(unauthRes.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();

    const validToken = createAdminSessionToken();
    cookieStoreMock.get.mockReturnValue({ value: validToken });

    const traversalRes = await proxyGet(
      new Request("http://localhost:3001/api/admin/tenants/../secret"),
      { params: Promise.resolve({ path: ["tenants", "..", "secret"] }) }
    );
    expect(traversalRes.status).toBe(400);

    const encodedTraversalRes = await proxyGet(
      new Request("http://localhost:3001/api/admin/tenants/%2e%2e"),
      { params: Promise.resolve({ path: ["tenants", "%2e%2e"] }) }
    );
    expect(encodedTraversalRes.status).toBe(400);

    const disallowedRes = await proxyGet(
      new Request("http://localhost:3001/api/admin/internal"),
      { params: Promise.resolve({ path: ["internal"] }) }
    );
    expect(disallowedRes.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("BFF proxy should forward GET/POST/PATCH with server-side x-admin-api-key when authenticated", async () => {
    const validToken = createAdminSessionToken();
    cookieStoreMock.get.mockReturnValue({ value: validToken });

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: "t-1", name: "Acme" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );

    const getRes = await proxyGet(
      new Request("http://localhost:3001/api/admin/tenants?limit=10", {
        headers: {
          cookie: `${ADMIN_SESSION_COOKIE_NAME}=secret-cookie`,
          "x-admin-api-key": "spoofed-client-key"
        }
      }),
      { params: Promise.resolve({ path: ["tenants"] }) }
    );
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ data: [{ id: "t-1", name: "Acme" }] });

    const [forwardedUrl, forwardedInit] = fetchMock.mock.calls[0];
    expect(forwardedUrl).toBe("http://backend.internal:3000/api/admin/tenants?limit=10");
    expect(forwardedInit?.method).toBe("GET");
    expect(forwardedInit?.headers).toEqual({
      "x-admin-api-key": "server-admin-key-123"
    });

    await proxyPost(
      new Request("http://localhost:3001/api/admin/tenants", {
        method: "POST",
        body: JSON.stringify({ name: "Beta", slug: "beta" })
      }),
      { params: Promise.resolve({ path: ["tenants"] }) }
    );
    expect(fetchMock.mock.calls[1][1]?.method).toBe("POST");

    await proxyPatch(
      new Request("http://localhost:3001/api/admin/tenants/t-1", {
        method: "PATCH",
        body: JSON.stringify({ status: "inactive" })
      }),
      { params: Promise.resolve({ path: ["tenants", "t-1"] }) }
    );
    expect(fetchMock.mock.calls[2][1]?.method).toBe("PATCH");
  });
});
