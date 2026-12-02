import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { parseEnv } from "./config/env.js";

const VALID_ADMIN_KEY = "super-secret-admin-api-key-2026";

describe("Admin API Key Authentication", () => {
  it("should return 401 UNAUTHORIZED when x-admin-api-key header is missing", async () => {
    const app = createApp({ adminApiKey: VALID_ADMIN_KEY });

    try {
      const response = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${randomUUID()}`
      });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        error: {
          code: "UNAUTHORIZED",
          message: "Unauthorized"
        }
      });
    } finally {
      await app.close();
    }
  });

  it("should return 401 UNAUTHORIZED when x-admin-api-key is incorrect", async () => {
    const app = createApp({ adminApiKey: VALID_ADMIN_KEY });

    try {
      const wrongKey = "wrong-secret-admin-api-key-2026";
      const response = await app.inject({
        method: "POST",
        url: "/api/admin/tenants",
        headers: {
          "x-admin-api-key": wrongKey
        },
        payload: {
          name: "Acme",
          slug: "acme"
        }
      });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        error: {
          code: "UNAUTHORIZED",
          message: "Unauthorized"
        }
      });
      expect(response.body).not.toContain(VALID_ADMIN_KEY);
      expect(response.body).not.toContain(wrongKey);
    } finally {
      await app.close();
    }
  });

  it("should return 401 UNAUTHORIZED without throwing when key has different length", async () => {
    const app = createApp({ adminApiKey: VALID_ADMIN_KEY });

    try {
      const shortRes = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${randomUUID()}`,
        headers: { "x-admin-api-key": "short" }
      });

      const longRes = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${randomUUID()}`,
        headers: { "x-admin-api-key": `${VALID_ADMIN_KEY}-extra-characters-here` }
      });

      expect(shortRes.statusCode).toBe(401);
      expect(longRes.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it("should allow access when x-admin-api-key is valid", async () => {
    const app = createApp({ adminApiKey: VALID_ADMIN_KEY });

    try {
      const response = await app.inject({
        method: "POST",
        url: "/api/admin/tenants",
        headers: {
          "x-admin-api-key": VALID_ADMIN_KEY
        },
        payload: {
          name: "Acme Corp",
          slug: "acme-corp"
        }
      });

      expect(response.statusCode).toBe(201);
      expect(response.json().data.slug).toBe("acme-corp");
      expect(response.body).not.toContain(VALID_ADMIN_KEY);
    } finally {
      await app.close();
    }
  });

  it("should protect every admin route against unauthenticated requests", async () => {
    const app = createApp({ adminApiKey: VALID_ADMIN_KEY });
    const tenantId = randomUUID();
    const agentId = randomUUID();
    const conversationId = randomUUID();

    const adminEndpoints: Array<{ method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; url: string }> = [
      { method: "GET", url: "/api/admin/tenants" },
      { method: "POST", url: "/api/admin/tenants" },
      { method: "GET", url: `/api/admin/tenants/${tenantId}` },
      { method: "PATCH", url: `/api/admin/tenants/${tenantId}` },
      { method: "POST", url: `/api/admin/tenants/${tenantId}/agents` },
      { method: "GET", url: `/api/admin/tenants/${tenantId}/agents` },
      { method: "PATCH", url: `/api/admin/tenants/${tenantId}/agents/${agentId}` },
      { method: "GET", url: `/api/admin/tenants/${tenantId}/conversations` },
      {
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/conversations/${conversationId}`
      },
      {
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/conversations/${conversationId}/messages`
      },
      {
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/conversations/${conversationId}/close`
      },
      {
        method: "GET",
        url: "/api/admin/tools"
      },
      {
        method: "GET",
        url: "/api/admin/models"
      },
      {
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/knowledge`
      },
      {
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/knowledge`
      },
      {
        method: "DELETE",
        url: `/api/admin/tenants/${tenantId}/knowledge/${conversationId}`
      },
      {
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/channels`
      },
      {
        method: "PUT",
        url: `/api/admin/tenants/${tenantId}/channels/whatsapp`
      },
      {
        method: "POST",
        url: `/api/admin/conversations/${conversationId}/resume-ai`
      },
      {
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/calendar`
      },
      {
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/calendar/connect-url`
      },
      {
        method: "PUT",
        url: `/api/admin/tenants/${tenantId}/calendar`
      },
      {
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/leads`
      },
      {
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/mercadolivre`
      },
      {
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/mercadolivre/connect-url`
      },
      {
        method: "PUT",
        url: `/api/admin/tenants/${tenantId}/mercadolivre`
      }
    ];

    try {
      for (const endpoint of adminEndpoints) {
        const res = await app.inject({
          method: endpoint.method,
          url: endpoint.url
        });

        expect(res.statusCode).toBe(401);
        expect(res.json().error.code).toBe("UNAUTHORIZED");
      }
    } finally {
      await app.close();
    }
  });

  it("should keep public routes like /health accessible without API key", async () => {
    const app = createApp({ adminApiKey: VALID_ADMIN_KEY });

    try {
      const res = await app.inject({
        method: "GET",
        url: "/health"
      });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        status: "ok",
        service: "ai-agent-platform"
      });
    } finally {
      await app.close();
    }
  });

  it("should fail closed when adminApiKey is empty or missing", async () => {
    const app = createApp({ adminApiKey: "   " });

    try {
      const res = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${randomUUID()}`,
        headers: {
          "x-admin-api-key": "   "
        }
      });

      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe("UNAUTHORIZED");
    } finally {
      await app.close();
    }
  });

  it("should prevent startup in production when ADMIN_API_KEY is missing or empty", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        PORT: "3000"
      })
    ).toThrow(/ADMIN_API_KEY/);

    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        PORT: "3000",
        ADMIN_API_KEY: "   "
      })
    ).toThrow(/ADMIN_API_KEY/);

    expect(() =>
      createApp({
        nodeEnv: "production",
        adminApiKey: undefined
      })
    ).toThrow(/ADMIN_API_KEY/);
  });
});
