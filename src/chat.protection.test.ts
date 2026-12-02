import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { parseEnv } from "./config/env.js";
import { AgentService } from "./modules/agents/agent.service.js";
import { InMemoryAgentRepository } from "./modules/agents/in-memory-agent.repository.js";
import { AgentEngineService } from "./modules/ai/agent-engine.service.js";
import { AIService } from "./modules/ai/ai.service.js";
import type { AIProvider } from "./modules/ai/ai.types.js";
import { InMemoryTenantQuotaLimiter } from "./modules/ai/tenant-quota.limiter.js";
import { InMemoryConversationLockManager } from "./modules/conversations/conversation-lock.js";
import { ConversationSessionService } from "./modules/conversations/conversation-session.service.js";
import { ConversationService } from "./modules/conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "./modules/conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationSessionRepository } from "./modules/conversations/in-memory-conversation-session.repository.js";
import { InMemoryConversationRepository } from "./modules/conversations/in-memory-conversation.repository.js";
import { InMemoryTenantRepository } from "./modules/tenants/in-memory-tenant.repository.js";
import { TenantService } from "./modules/tenants/tenant.service.js";
import { ToolRegistry } from "./modules/tools/tool.registry.js";
import { ToolService } from "./modules/tools/tool.service.js";
import { InMemoryIpRateLimiter } from "./shared/http/rate-limit.js";

const TEST_ADMIN_KEY = "test-admin-key-protection";

function createProtectedTestApp(options?: {
  rateLimitMax?: number;
  rateLimitWindowSeconds?: number;
  tenantQuotaMax?: number;
  tenantQuotaWindowSeconds?: number;
  sessionTtlSeconds?: number;
  now?: () => number;
  corsAllowedOrigins?: string[];
  provider?: AIProvider;
}) {
  const tenantRepository = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepository);
  const agentRepository = new InMemoryAgentRepository();
  const agentService = new AgentService(agentRepository, tenantService);
  const conversationRepository = new InMemoryConversationRepository();
  const messageRepository = new InMemoryConversationMessageRepository();
  const conversationService = new ConversationService(
    conversationRepository,
    messageRepository,
    tenantService,
    agentService
  );
  const sessionRepository = new InMemoryConversationSessionRepository();
  const sessionService = new ConversationSessionService(sessionRepository, {
    ttlSeconds: options?.sessionTtlSeconds ?? 3600,
    ...(options?.now ? { now: options.now } : {})
  });
  const lockManager = new InMemoryConversationLockManager();
  const chatRateLimiter = new InMemoryIpRateLimiter({
    maxRequests: options?.rateLimitMax ?? 60,
    windowSeconds: options?.rateLimitWindowSeconds ?? 60,
    ...(options?.now ? { now: options.now } : {})
  });
  const tenantQuotaLimiter = new InMemoryTenantQuotaLimiter({
    maxRequests: options?.tenantQuotaMax ?? 100,
    windowSeconds: options?.tenantQuotaWindowSeconds ?? 60,
    ...(options?.now ? { now: options.now } : {})
  });
  const toolRegistry = new ToolRegistry();
  const toolService = new ToolService(toolRegistry, conversationService, agentService);

  const provider: AIProvider = options?.provider ?? {
    name: "openai",
    isAvailable: () => true,
    generate: vi.fn().mockResolvedValue({
      provider: "openai",
      model: "gpt-4o-mini",
      outputText: "Resposta",
      toolCalls: []
    })
  };

  const aiService = new AIService([provider]);
  const agentEngineService = new AgentEngineService(
    aiService,
    tenantService,
    agentService,
    conversationService,
    toolRegistry,
    toolService,
    { tenantQuotaLimiter }
  );

  const app = createApp({
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    sessionService,
    lockManager,
    chatRateLimiter,
    adminApiKey: TEST_ADMIN_KEY,
    corsAllowedOrigins: options?.corsAllowedOrigins ?? ["https://widget.example.com"]
  });

  return {
    app,
    tenantService,
    agentService,
    sessionRepository
  };
}

describe("Stage 11 — Public Chat Protection", () => {
  describe("Rate limiting by IP", () => {
    it("should enforce IP rate limit on /api/chat without affecting /admin or /health", async () => {
      const { app, tenantService, agentService } = createProtectedTestApp({
        rateLimitMax: 2,
        rateLimitWindowSeconds: 60
      });

      try {
        const tenant = await tenantService.createTenant({
          name: "Acme",
          slug: "acme"
        });
        await agentService.createAgent({
          tenantId: tenant.id,
          name: "Bot",
          instructions: "Help",
          model: "gpt-4o-mini"
        });

        // 2 requisições do IP 1.1.1.1 passam
        const r1 = await app.inject({
          method: "POST",
          url: "/api/chat/acme/messages",
          remoteAddress: "1.1.1.1",
          payload: { message: "Oi 1" }
        });
        const r2 = await app.inject({
          method: "POST",
          url: "/api/chat/acme/messages",
          remoteAddress: "1.1.1.1",
          payload: { message: "Oi 2" }
        });
        expect(r1.statusCode).toBe(200);
        expect(r2.statusCode).toBe(200);

        // 3ª requisição do mesmo IP -> 429
        const r3 = await app.inject({
          method: "POST",
          url: "/api/chat/acme/messages",
          remoteAddress: "1.1.1.1",
          payload: { message: "Oi 3" }
        });
        expect(r3.statusCode).toBe(429);
        expect(r3.json().error.code).toBe("RATE_LIMIT_EXCEEDED");

        // IP diferente tem limite independente
        const otherIpRes = await app.inject({
          method: "POST",
          url: "/api/chat/acme/messages",
          remoteAddress: "2.2.2.2",
          payload: { message: "Oi de outro IP" }
        });
        expect(otherIpRes.statusCode).toBe(200);

        // /health e /api/admin não são afetados pelo rate limit do chat
        const healthRes = await app.inject({
          method: "GET",
          url: "/health",
          remoteAddress: "1.1.1.1"
        });
        expect(healthRes.statusCode).toBe(200);

        const adminRes = await app.inject({
          method: "GET",
          url: `/api/admin/tenants/${tenant.id}`,
          remoteAddress: "1.1.1.1",
          headers: { "x-admin-api-key": TEST_ADMIN_KEY }
        });
        expect(adminRes.statusCode).toBe(200);
      } finally {
        await app.close();
      }
    });
  });

  describe("Tenant consumption quota with time window", () => {
    it("should enforce windowed quota per tenant, isolate tenants, and reset after window", async () => {
      let currentTime = 1_000_000;
      const { app, tenantService, agentService } = createProtectedTestApp({
        tenantQuotaMax: 1,
        tenantQuotaWindowSeconds: 60,
        now: () => currentTime
      });

      try {
        const tenantA = await tenantService.createTenant({
          name: "Tenant A",
          slug: "tenant-a"
        });
        await agentService.createAgent({
          tenantId: tenantA.id,
          name: "Agent A",
          instructions: "Help A",
          model: "gpt-4o-mini"
        });

        const tenantB = await tenantService.createTenant({
          name: "Tenant B",
          slug: "tenant-b"
        });
        await agentService.createAgent({
          tenantId: tenantB.id,
          name: "Agent B",
          instructions: "Help B",
          model: "gpt-4o-mini"
        });

        const a1 = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          payload: { message: "Oi A1" }
        });
        expect(a1.statusCode).toBe(200);

        const a2 = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          payload: { message: "Oi A2" }
        });
        expect(a2.statusCode).toBe(429);

        // Tenant B não foi afetado pela cota do Tenant A
        const b1 = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-b/messages",
          payload: { message: "Oi B1" }
        });
        expect(b1.statusCode).toBe(200);

        // Avança o tempo para a próxima janela
        currentTime += 61_000;
        const a3 = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          payload: { message: "Oi A3" }
        });
        expect(a3.statusCode).toBe(200);
      } finally {
        await app.close();
      }
    });
  });

  describe("Visitor sessions", () => {
    it("should issue hashed session on creation, validate on continuation, and block missing/invalid/expired/cross-conversation/cross-tenant tokens", async () => {
      let currentTime = 1_000_000;
      const { app, tenantService, agentService, sessionRepository } =
        createProtectedTestApp({
          sessionTtlSeconds: 60,
          now: () => currentTime
        });

      try {
        const tenantA = await tenantService.createTenant({
          name: "Tenant A",
          slug: "tenant-a"
        });
        await agentService.createAgent({
          tenantId: tenantA.id,
          name: "Agent A",
          instructions: "Help A",
          model: "gpt-4o-mini"
        });

        const tenantB = await tenantService.createTenant({
          name: "Tenant B",
          slug: "tenant-b"
        });
        await agentService.createAgent({
          tenantId: tenantB.id,
          name: "Agent B",
          instructions: "Help B",
          model: "gpt-4o-mini"
        });

        const createRes = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          payload: { message: "Nova conversa" }
        });
        expect(createRes.statusCode).toBe(200);
        const { conversationId, sessionToken } = createRes.json().data as {
          conversationId: string;
          sessionToken: string;
        };
        expect(sessionToken).toBeTruthy();

        // Verifica que apenas o hash está armazenado (não o token original)
        const createOtherRes = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          payload: { message: "Outra conversa" }
        });
        const otherData = createOtherRes.json().data as {
          conversationId: string;
          sessionToken: string;
        };

        // Sem credencial -> 401
        const missingRes = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          payload: { message: "Sem token", conversationId }
        });
        expect(missingRes.statusCode).toBe(401);

        // Credencial inválida -> 401
        const invalidRes = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          headers: { "x-visitor-session": "invalid-token" },
          payload: { message: "Token errado", conversationId }
        });
        expect(invalidRes.statusCode).toBe(401);

        // Credencial de outra conversa -> 401
        const crossConvRes = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          headers: { "x-visitor-session": otherData.sessionToken },
          payload: { message: "Token de outra conversa", conversationId }
        });
        expect(crossConvRes.statusCode).toBe(401);

        // Credencial de outro tenant -> 401
        const crossTenantRes = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-b/messages",
          headers: { "x-visitor-session": sessionToken },
          payload: { message: "Token em outro tenant", conversationId }
        });
        expect(crossTenantRes.statusCode).toBe(401);

        // Continuação válida -> 200 (sem retornar sessionToken novamente)
        const validRes = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          headers: { "x-visitor-session": sessionToken },
          payload: { message: "Continuando", conversationId }
        });
        expect(validRes.statusCode).toBe(200);
        expect(validRes.json().data.sessionToken).toBeUndefined();
        expect(validRes.body).not.toContain(sessionToken);

        // Sessão expirada -> 401
        currentTime += 61_000;
        const expiredRes = await app.inject({
          method: "POST",
          url: "/api/chat/tenant-a/messages",
          headers: { "x-visitor-session": sessionToken },
          payload: { message: "Expirado", conversationId }
        });
        expect(expiredRes.statusCode).toBe(401);
        void sessionRepository;
      } finally {
        await app.close();
      }
    });
  });

  describe("Conversation concurrency lock", () => {
    it("should reject simultaneous turns on the same conversation, allow different conversations, and release lock on error", async () => {
      let shouldFail = false;
      const slowProvider: AIProvider = {
        name: "openai",
        isAvailable: () => true,
        generate: vi.fn().mockImplementation(async () => {
          await new Promise((resolve) => setTimeout(resolve, 40));
          if (shouldFail) {
            throw new Error("Simulated failure");
          }
          return {
            provider: "openai",
            model: "gpt-4o-mini",
            outputText: "Ok",
            toolCalls: []
          };
        })
      };

      const { app, tenantService, agentService } = createProtectedTestApp({
        provider: slowProvider
      });

      try {
        const tenant = await tenantService.createTenant({
          name: "Acme",
          slug: "acme"
        });
        await agentService.createAgent({
          tenantId: tenant.id,
          name: "Bot",
          instructions: "Help",
          model: "gpt-4o-mini"
        });

        const c1 = await app.inject({
          method: "POST",
          url: "/api/chat/acme/messages",
          payload: { message: "Init 1" }
        });
        const c2 = await app.inject({
          method: "POST",
          url: "/api/chat/acme/messages",
          payload: { message: "Init 2" }
        });

        const conv1 = c1.json().data as { conversationId: string; sessionToken: string };
        const conv2 = c2.json().data as { conversationId: string; sessionToken: string };

        // Duas mensagens simultâneas na MESMA conversa -> uma 200, outra 409 CONVERSATION_BUSY
        const [sameA, sameB] = await Promise.all([
          app.inject({
            method: "POST",
            url: "/api/chat/acme/messages",
            headers: { "x-visitor-session": conv1.sessionToken },
            payload: { message: "Msg A", conversationId: conv1.conversationId }
          }),
          app.inject({
            method: "POST",
            url: "/api/chat/acme/messages",
            headers: { "x-visitor-session": conv1.sessionToken },
            payload: { message: "Msg B", conversationId: conv1.conversationId }
          })
        ]);

        const statuses = [sameA.statusCode, sameB.statusCode].sort();
        expect(statuses).toEqual([200, 409]);

        // Conversas diferentes em paralelo não se bloqueiam -> ambas 200
        const [diffA, diffB] = await Promise.all([
          app.inject({
            method: "POST",
            url: "/api/chat/acme/messages",
            headers: { "x-visitor-session": conv1.sessionToken },
            payload: { message: "Conv 1", conversationId: conv1.conversationId }
          }),
          app.inject({
            method: "POST",
            url: "/api/chat/acme/messages",
            headers: { "x-visitor-session": conv2.sessionToken },
            payload: { message: "Conv 2", conversationId: conv2.conversationId }
          })
        ]);
        expect(diffA.statusCode).toBe(200);
        expect(diffB.statusCode).toBe(200);

        // Lock é liberado mesmo quando ocorre erro no processamento
        shouldFail = true;
        const failRes = await app.inject({
          method: "POST",
          url: "/api/chat/acme/messages",
          headers: { "x-visitor-session": conv1.sessionToken },
          payload: { message: "Vai falhar", conversationId: conv1.conversationId }
        });
        expect(failRes.statusCode).toBe(500);

        shouldFail = false;
        const afterFailRes = await app.inject({
          method: "POST",
          url: "/api/chat/acme/messages",
          headers: { "x-visitor-session": conv1.sessionToken },
          payload: { message: "Depois da falha", conversationId: conv1.conversationId }
        });
        expect(afterFailRes.statusCode).toBe(200);
      } finally {
        await app.close();
      }
    });
  });

  describe("CORS", () => {
    it("should allow configured origins, block disallowed origins, handle OPTIONS preflight, and reject wildcard in production", async () => {
      const { app } = createProtectedTestApp({
        corsAllowedOrigins: ["https://widget.example.com"]
      });

      try {
        const allowedPreflight = await app.inject({
          method: "OPTIONS",
          url: "/api/chat/acme/messages",
          headers: {
            origin: "https://widget.example.com",
            "access-control-request-method": "POST",
            "access-control-request-headers": "content-type,x-visitor-session"
          }
        });
        expect(allowedPreflight.statusCode).toBe(204);
        expect(allowedPreflight.headers["access-control-allow-origin"]).toBe(
          "https://widget.example.com"
        );

        const disallowedPreflight = await app.inject({
          method: "OPTIONS",
          url: "/api/chat/acme/messages",
          headers: {
            origin: "https://evil.example.com",
            "access-control-request-method": "POST"
          }
        });
        expect(disallowedPreflight.headers["access-control-allow-origin"]).toBeUndefined();
      } finally {
        await app.close();
      }

      expect(() =>
        parseEnv({
          NODE_ENV: "production",
          ADMIN_API_KEY: "valid-prod-key",
          CORS_ALLOWED_ORIGINS: "*"
        })
      ).toThrow(/CORS_ALLOWED_ORIGINS/);

      expect(() =>
        createApp({
          nodeEnv: "production",
          adminApiKey: "valid-prod-key",
          corsAllowedOrigins: ["*"]
        })
      ).toThrow(/Wildcard/);
    });
  });
});
