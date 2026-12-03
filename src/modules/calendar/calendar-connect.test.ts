import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { AgentService } from "../agents/agent.service.js";
import { InMemoryAgentRepository } from "../agents/in-memory-agent.repository.js";
import { AgentEngineService } from "../ai/agent-engine.service.js";
import { AIService } from "../ai/ai.service.js";
import { ConversationLockManager } from "../conversations/conversation-lock.js";
import { InMemoryConversationLockManager } from "../conversations/conversation-lock.js";
import { ConversationSessionService } from "../conversations/conversation-session.service.js";
import { ConversationService } from "../conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "../conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationSessionRepository } from "../conversations/in-memory-conversation-session.repository.js";
import { InMemoryConversationRepository } from "../conversations/in-memory-conversation.repository.js";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import { ToolRegistry } from "../tools/tool.registry.js";
import { ToolService } from "../tools/tool.service.js";
import { InMemoryIpRateLimiter } from "../../shared/http/rate-limit.js";
import {
  signCalendarConnectToken,
  verifyCalendarConnectToken
} from "./calendar-connect-token.js";
import { CalendarConnectTokenError } from "./calendar.errors.js";
import { CalendarService } from "./calendar.service.js";
import type { GoogleCalendarClient } from "./calendar.types.js";
import { InMemoryCalendarRepository } from "./in-memory-calendar.repository.js";

function createCalendarTestApp(options?: { exchangeShouldFail?: boolean }) {
  const tenantService = new TenantService(new InMemoryTenantRepository());
  const agentService = new AgentService(new InMemoryAgentRepository(), tenantService);
  const conversationService = new ConversationService(
    new InMemoryConversationRepository(),
    new InMemoryConversationMessageRepository(),
    tenantService,
    agentService
  );
  const sessionService = new ConversationSessionService(
    new InMemoryConversationSessionRepository()
  );
  const lockManager: ConversationLockManager = new InMemoryConversationLockManager();
  const chatRateLimiter = new InMemoryIpRateLimiter({
    maxRequests: 60,
    windowSeconds: 60
  });
  const toolRegistry = new ToolRegistry();
  const toolService = new ToolService(toolRegistry, conversationService, agentService);
  const aiService = new AIService([]);
  const agentEngineService = new AgentEngineService(
    aiService,
    tenantService,
    agentService,
    conversationService,
    toolRegistry,
    toolService
  );

  const calendarRepository = new InMemoryCalendarRepository();
  const mockGoogleClient: GoogleCalendarClient = {
    exchangeCode: options?.exchangeShouldFail
      ? vi.fn().mockRejectedValue(new Error("OAuth exchange failed"))
      : vi.fn().mockResolvedValue({
          accessToken: "super-secret-google-access-token",
          refreshToken: "super-secret-google-refresh-token",
          expiresInSeconds: 3600
        }),
    refreshAccessToken: vi.fn().mockResolvedValue({
      accessToken: "refreshed-access-token",
      expiresInSeconds: 3600
    }),
    getFreeBusy: vi.fn().mockResolvedValue([]),
    createMeetEvent: vi.fn().mockResolvedValue({
      eventId: "evt-1",
      hangoutLink: "https://meet.google.com/aaa-bbbb-ccc",
      htmlLink: "https://calendar.google.com/event?eid=1"
    })
  };

  const calendarService = new CalendarService(
    calendarRepository,
    tenantService,
    mockGoogleClient,
    {
      clientId: "google-client-id",
      clientSecret: "google-client-secret",
      redirectUri: "https://api.example.com/api/webhooks/google/oauth/callback",
      stateSecret: "calendar-test-secret",
      adminFrontendUrl: "https://app.example.com"
    }
  );

  const app = createApp({
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    sessionService,
    lockManager,
    chatRateLimiter,
    toolRegistry,
    aiService,
    calendarService,
    adminApiKey: "test-admin-key",
    adminFrontendUrl: "https://app.example.com"
  });

  return { app, tenantService, calendarService, calendarRepository };
}

describe("Calendar Connect Token & Self-Service OAuth Flow", () => {
  it("should sign and verify connectToken and reject expired, tampered, or mismatched slug tokens", () => {
    const secret = "unit-test-secret";
    const now = 1_700_000_000;

    const { token, expiresAt } = signCalendarConnectToken({
      tenantId: "tenant-123",
      slug: "nelo-advocacia",
      secret,
      nowSeconds: now
    });

    expect(expiresAt.getTime()).toBe((now + 72 * 60 * 60) * 1000);

    const verified = verifyCalendarConnectToken(
      token,
      "nelo-advocacia",
      secret,
      now + 60
    );
    expect(verified).toEqual({
      tenantId: "tenant-123",
      slug: "nelo-advocacia",
      purpose: "calendar_connect",
      exp: now + 72 * 60 * 60
    });

    // Expirado
    expect(() =>
      verifyCalendarConnectToken(
        token,
        "nelo-advocacia",
        secret,
        now + 72 * 60 * 60 + 1
      )
    ).toThrow(CalendarConnectTokenError);

    // Slug divergente
    expect(() =>
      verifyCalendarConnectToken(token, "outro-cliente", secret, now + 60)
    ).toThrow(CalendarConnectTokenError);

    // Adulterado
    const tampered = `${token.slice(0, -4)}AAAA`;
    expect(() =>
      verifyCalendarConnectToken(tampered, "nelo-advocacia", secret, now + 60)
    ).toThrow(CalendarConnectTokenError);
  });

  it("should generate connect-link via admin route, validate public endpoints without leaking tokens, and redirect OAuth callback to /conectar/:slug", async () => {
    const { app, tenantService, calendarRepository } = createCalendarTestApp();

    try {
      const tenant = await tenantService.createTenant({
        name: "Nelo Advocacia",
        slug: "nelo-advocacia"
      });

      // Sem admin key deve falhar
      const unauthRes = await app.inject({
        method: "POST",
        url: `/api/admin/tenants/${tenant.id}/calendar/connect-link`
      });
      expect(unauthRes.statusCode).toBe(401);

      // Admin gera link exclusivo
      const linkRes = await app.inject({
        method: "POST",
        url: `/api/admin/tenants/${tenant.id}/calendar/connect-link`,
        headers: { "x-admin-api-key": "test-admin-key" }
      });
      expect(linkRes.statusCode).toBe(200);
      const linkBody = linkRes.json().data as { url: string; expiresAt: string };
      expect(linkBody.expiresAt).toBeTruthy();

      const parsedLink = new URL(linkBody.url);
      expect(parsedLink.origin).toBe("https://app.example.com");
      expect(parsedLink.pathname).toBe("/conectar/nelo-advocacia");
      const connectToken = parsedLink.searchParams.get("token")!;
      expect(connectToken).toBeTruthy();

      // Endpoint público rejeita slug divergente
      const wrongSlugRes = await app.inject({
        method: "GET",
        url: `/api/public/calendar-connect/outro-tenant?token=${encodeURIComponent(connectToken)}`
      });
      expect(wrongSlugRes.statusCode).toBe(401);

      // Endpoint público retorna status seguro antes da conexão
      const statusBeforeRes = await app.inject({
        method: "GET",
        url: `/api/public/calendar-connect/nelo-advocacia?token=${encodeURIComponent(connectToken)}`
      });
      expect(statusBeforeRes.statusCode).toBe(200);
      expect(statusBeforeRes.json().data).toEqual({
        tenantName: "Nelo Advocacia",
        slug: "nelo-advocacia",
        connected: false,
        connectedEmail: null
      });

      // Endpoint público gera URL OAuth do Google com state client_portal
      const oauthUrlRes = await app.inject({
        method: "POST",
        url: "/api/public/calendar-connect/nelo-advocacia/oauth-url",
        headers: { "x-connect-token": connectToken }
      });
      expect(oauthUrlRes.statusCode).toBe(200);
      const googleAuthUrl = new URL(oauthUrlRes.json().data.url as string);
      expect(googleAuthUrl.origin).toBe("https://accounts.google.com");
      const clientPortalState = googleAuthUrl.searchParams.get("state")!;
      expect(clientPortalState).toBeTruthy();

      // Callback OAuth do Google para client_portal redireciona para /conectar/:slug?token=...&status=connected
      const callbackRes = await app.inject({
        method: "GET",
        url: `/api/webhooks/google/oauth/callback?code=auth-code-123&state=${encodeURIComponent(clientPortalState)}`
      });
      expect(callbackRes.statusCode).toBe(302);
      const redirectLocation = new URL(callbackRes.headers.location as string);
      expect(redirectLocation.origin).toBe("https://app.example.com");
      expect(redirectLocation.pathname).toBe("/conectar/nelo-advocacia");
      expect(redirectLocation.searchParams.get("token")).toBe(connectToken);
      expect(redirectLocation.searchParams.get("status")).toBe("connected");

      // Verifica que os tokens foram salvos no banco, mas NÃO vazam no endpoint público
      const saved = await calendarRepository.findByTenantId(tenant.id);
      expect(saved?.accessToken).toBe("super-secret-google-access-token");
      expect(saved?.refreshToken).toBe("super-secret-google-refresh-token");

      const statusAfterRes = await app.inject({
        method: "GET",
        url: "/api/public/calendar-connect/nelo-advocacia",
        headers: { "x-connect-token": connectToken }
      });
      expect(statusAfterRes.statusCode).toBe(200);
      expect(statusAfterRes.json().data).toEqual({
        tenantName: "Nelo Advocacia",
        slug: "nelo-advocacia",
        connected: true,
        connectedEmail: null
      });
      const rawAfterBody = statusAfterRes.body;
      expect(rawAfterBody).not.toContain("super-secret-google-access-token");
      expect(rawAfterBody).not.toContain("super-secret-google-refresh-token");
      expect(rawAfterBody).not.toContain("accessToken");
      expect(rawAfterBody).not.toContain("refreshToken");

      // Fluxo admin existente continua redirecionando para /admin/tenants/:id?calendar=connected
      const adminOAuthRes = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${tenant.id}/calendar/connect-url`,
        headers: { "x-admin-api-key": "test-admin-key" }
      });
      const adminState = new URL(adminOAuthRes.json().data.url as string).searchParams.get(
        "state"
      )!;
      const adminCallbackRes = await app.inject({
        method: "GET",
        url: `/api/webhooks/google/oauth/callback?code=auth-code-admin&state=${encodeURIComponent(adminState)}`
      });
      expect(adminCallbackRes.statusCode).toBe(302);
      expect(adminCallbackRes.headers.location).toBe(
        `https://app.example.com/admin/tenants/${tenant.id}?calendar=connected`
      );
    } finally {
      await app.close();
    }
  });

  it("should redirect client_portal OAuth callback with status=error when Google returns error or exchange fails", async () => {
    const { app, tenantService } = createCalendarTestApp({ exchangeShouldFail: true });

    try {
      const tenant = await tenantService.createTenant({
        name: "Nelo Advocacia",
        slug: "nelo-advocacia"
      });

      const linkRes = await app.inject({
        method: "POST",
        url: `/api/admin/tenants/${tenant.id}/calendar/connect-link`,
        headers: { "x-admin-api-key": "test-admin-key" }
      });
      const connectToken = new URL(linkRes.json().data.url as string).searchParams.get(
        "token"
      )!;

      const oauthUrlRes = await app.inject({
        method: "POST",
        url: "/api/public/calendar-connect/nelo-advocacia/oauth-url",
        headers: { "x-connect-token": connectToken }
      });
      const clientPortalState = new URL(
        oauthUrlRes.json().data.url as string
      ).searchParams.get("state")!;

      const callbackFailRes = await app.inject({
        method: "GET",
        url: `/api/webhooks/google/oauth/callback?code=bad-code&state=${encodeURIComponent(clientPortalState)}`
      });
      expect(callbackFailRes.statusCode).toBe(302);
      const redirectUrl = new URL(callbackFailRes.headers.location as string);
      expect(redirectUrl.pathname).toBe("/conectar/nelo-advocacia");
      expect(redirectUrl.searchParams.get("status")).toBe("error");
      expect(redirectUrl.searchParams.get("token")).toBe(connectToken);
    } finally {
      await app.close();
    }
  });
});
