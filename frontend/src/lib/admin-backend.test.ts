import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchAdminOverviewData,
  fetchAdminTenantDetailData,
  fetchAdminTenantsData
} from "./admin-backend";

describe("admin-backend helpers", () => {
  const originalAdminKey = process.env.ADMIN_API_KEY;
  const originalBackendUrl = process.env.BACKEND_API_URL;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    process.env.ADMIN_API_KEY = "test-admin-key";
    process.env.BACKEND_API_URL = "http://backend.internal:3000";
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    process.env.ADMIN_API_KEY = originalAdminKey;
    process.env.BACKEND_API_URL = originalBackendUrl;
    vi.unstubAllGlobals();
  });

  it("should distinguish HTTP errors (403/500) from real network failures in fetchAdminTenantDetailData", async () => {
    const tenantId = "11111111-1111-4111-8111-111111111111";

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "FORBIDDEN" } }), { status: 403 })
    );
    const forbiddenResult = await fetchAdminTenantDetailData(tenantId);
    expect(forbiddenResult.notFound).toBe(false);
    expect(forbiddenResult.backendError).toContain("HTTP 403");
    expect(forbiddenResult.backendError).not.toContain("Não foi possível conectar");

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "INTERNAL_ERROR" } }), { status: 500 })
    );
    const serverErrorResult = await fetchAdminTenantDetailData(tenantId);
    expect(serverErrorResult.backendError).toContain("HTTP 500");

    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const networkErrorResult = await fetchAdminTenantDetailData(tenantId);
    expect(networkErrorResult.backendError).toBe(
      "Não foi possível conectar ao backend da plataforma. Verifique se a API está em execução."
    );
  });

  it("should distinguish HTTP errors from network failures in overview and tenants helpers", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "INTERNAL_ERROR" } }), { status: 500 })
    );
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), { status: 200 })
    );
    const overviewErr = await fetchAdminOverviewData();
    expect(overviewErr.backendError).toContain("HTTP 500");

    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const tenantsNetErr = await fetchAdminTenantsData();
    expect(tenantsNetErr.backendError).toBe(
      "Não foi possível conectar ao backend da plataforma. Verifique se a API está em execução."
    );
  });
});
