import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { AgentService } from "./modules/agents/agent.service.js";
import { InMemoryAgentRepository } from "./modules/agents/in-memory-agent.repository.js";
import { AgentEngineService } from "./modules/ai/agent-engine.service.js";
import { AIService } from "./modules/ai/ai.service.js";
import type { AIProvider } from "./modules/ai/ai.types.js";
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

const TEST_ADMIN_KEY = "test-admin-key-history-suite";

function createHistoryTestContext(options?: {
  rateLimitMax?: number;
  sessionTtlSeconds?: number;
  now?: () => number;
}) {
  const tenantRepository = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepository);
  const toolRegistry = new ToolRegistry();
  const agentRepository = new InMemoryAgentRepository();
  const agentService = new AgentService(agentRepository, tenantService, toolRegistry);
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
    windowSeconds: 60,
    ...(options?.now ? { now: options.now } : {})
  });
  const toolService = new ToolService(toolRegistry, conversationService, agentService);

  const mockProvider: AIProvider = {
    name: "openai",
    isAvailable: () => true,
    generate: vi
      .fn()
      .mockResolvedValueOnce({
        provider: "openai",
        model: "gpt-4o-mini",
        outputText: "Primeira resposta",
        toolCalls: []
      })
      .mockResolvedValueOnce({
        provider: "openai",
        model: "gpt-4o-mini",
        outputText: "Segunda resposta",
        toolCalls: []
      })
  };

  const aiService = new AIService([mockProvider]);
  const agentEngineService = new AgentEngineService(
    aiService,
    tenantService,
    agentService,
    conversationService,
    toolRegistry,
    toolService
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
    adminApiKey: TEST_ADMIN_KEY
  });

  return {
    app,
    tenantService,
    agentService,
    conversationService,
    sessionService
  };
}

describe("Stage 14 — Public Chat History API", () => {
  it("should retrieve messages in chronological order with valid session, without ADMIN_API_KEY, without leaking secrets or mutating state", async () => {
    const { app, tenantService, agentService, conversationService } =
      createHistoryTestContext();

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

      const msg1Res = await app.inject({
        method: "POST",
        url: "/api/chat/acme/messages",
        payload: { message: "Pergunta 1" }
      });
      const { conversationId, sessionToken } = msg1Res.json().data as {
        conversationId: string;
        sessionToken: string;
      };

      await app.inject({
        method: "POST",
        url: "/api/chat/acme/messages",
        headers: { "x-visitor-session": sessionToken },
        payload: { message: "Pergunta 2", conversationId }
      });

      const historyRes = await app.inject({
        method: "GET",
        url: `/api/chat/acme/conversations/${conversationId}/messages`,
        headers: { "x-visitor-session": sessionToken }
      });

      expect(historyRes.statusCode).toBe(200);
      const body = historyRes.json() as {
        data: {
          conversationId: string;
          messages: Array<{
            id: string;
            role: string;
            content: string;
            createdAt: string;
            tenantId?: string;
            tokenHash?: string;
          }>;
        };
      };

      expect(body.data.conversationId).toBe(conversationId);
      expect(body.data.messages.map((m) => ({ role: m.role, content: m.content }))).toEqual([
        { role: "user", content: "Pergunta 1" },
        { role: "assistant", content: "Primeira resposta" },
        { role: "user", content: "Pergunta 2" },
        { role: "assistant", content: "Segunda resposta" }
      ]);

      // Não expõe tenantId, hashes ou tokens na resposta
      expect(historyRes.body).not.toContain(tenant.id);
      expect(historyRes.body).not.toContain(sessionToken);
      for (const msg of body.data.messages) {
        expect("tenantId" in msg).toBe(false);
        expect("tokenHash" in msg).toBe(false);
      }

      // Não altera estado ou quantidade de mensagens da conversa
      const persistedConv = await conversationService.getConversationById(
        tenant.id,
        conversationId
      );
      expect(persistedConv.status).toBe("open");
      const persistedMsgs = await conversationService.getMessages(
        tenant.id,
        conversationId
      );
      expect(persistedMsgs).toHaveLength(4);
    } finally {
      await app.close();
    }
  });

  it("should return an empty message list for a conversation with no messages", async () => {
    const { app, tenantService, agentService, conversationService, sessionService } =
      createHistoryTestContext();

    try {
      const tenant = await tenantService.createTenant({
        name: "Acme",
        slug: "acme"
      });
      const agent = await agentService.createAgent({
        tenantId: tenant.id,
        name: "Bot",
        instructions: "Help",
        model: "gpt-4o-mini"
      });
      const conv = await conversationService.createConversation({
        tenantId: tenant.id,
        agentId: agent.id,
        channel: "web"
      });
      const session = await sessionService.createSession(tenant.id, conv.id);

      const res = await app.inject({
        method: "GET",
        url: `/api/chat/acme/conversations/${conv.id}/messages`,
        headers: { "x-visitor-session": session.sessionToken }
      });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        data: {
          conversationId: conv.id,
          messages: []
        }
      });
    } finally {
      await app.close();
    }
  });

  it("should reject missing, invalid, expired, cross-conversation, cross-tenant tokens, invalid IDs, and missing/inactive tenants", async () => {
    let currentTime = 1_000_000;
    const { app, tenantService, agentService } = createHistoryTestContext({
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

      await tenantService.createTenant({
        name: "Inactive Co",
        slug: "inactive-co",
        status: "inactive"
      });

      const conv1Res = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        payload: { message: "Conv 1" }
      });
      const conv1 = conv1Res.json().data as {
        conversationId: string;
        sessionToken: string;
      };

      const conv2Res = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        payload: { message: "Conv 2" }
      });
      const conv2 = conv2Res.json().data as {
        conversationId: string;
        sessionToken: string;
      };

      // Sem header x-visitor-session -> 401
      const missingRes = await app.inject({
        method: "GET",
        url: `/api/chat/tenant-a/conversations/${conv1.conversationId}/messages`
      });
      expect(missingRes.statusCode).toBe(401);

      // Token inválido -> 401
      const invalidTokenRes = await app.inject({
        method: "GET",
        url: `/api/chat/tenant-a/conversations/${conv1.conversationId}/messages`,
        headers: { "x-visitor-session": "invalid-token" }
      });
      expect(invalidTokenRes.statusCode).toBe(401);

      // Token de outra conversa -> 401
      const otherConvRes = await app.inject({
        method: "GET",
        url: `/api/chat/tenant-a/conversations/${conv1.conversationId}/messages`,
        headers: { "x-visitor-session": conv2.sessionToken }
      });
      expect(otherConvRes.statusCode).toBe(401);

      // Acesso cruzado em outro tenant -> 401
      const crossTenantRes = await app.inject({
        method: "GET",
        url: `/api/chat/tenant-b/conversations/${conv1.conversationId}/messages`,
        headers: { "x-visitor-session": conv1.sessionToken }
      });
      expect(crossTenantRes.statusCode).toBe(401);

      // Tenant inexistente -> 404
      const missingTenantRes = await app.inject({
        method: "GET",
        url: `/api/chat/non-existent/conversations/${conv1.conversationId}/messages`,
        headers: { "x-visitor-session": conv1.sessionToken }
      });
      expect(missingTenantRes.statusCode).toBe(404);

      // Tenant inativo -> 403
      const inactiveTenantRes = await app.inject({
        method: "GET",
        url: `/api/chat/inactive-co/conversations/${conv1.conversationId}/messages`,
        headers: { "x-visitor-session": conv1.sessionToken }
      });
      expect(inactiveTenantRes.statusCode).toBe(403);

      // conversationId inválido -> 400
      const invalidIdRes = await app.inject({
        method: "GET",
        url: "/api/chat/tenant-a/conversations/not-a-uuid/messages",
        headers: { "x-visitor-session": conv1.sessionToken }
      });
      expect(invalidIdRes.statusCode).toBe(400);

      // Sessão expirada -> 401
      currentTime += 61_000;
      const expiredRes = await app.inject({
        method: "GET",
        url: `/api/chat/tenant-a/conversations/${conv1.conversationId}/messages`,
        headers: { "x-visitor-session": conv1.sessionToken }
      });
      expect(expiredRes.statusCode).toBe(401);
      void randomUUID;
    } finally {
      await app.close();
    }
  });

  it("should enforce IP rate limiting on history endpoint", async () => {
    const { app, tenantService, agentService } = createHistoryTestContext({
      rateLimitMax: 2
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

      const createRes = await app.inject({
        method: "POST",
        url: "/api/chat/acme/messages",
        remoteAddress: "9.9.9.9",
        payload: { message: "Oi" }
      });
      const { conversationId, sessionToken } = createRes.json().data as {
        conversationId: string;
        sessionToken: string;
      };

      // 2ª requisição do IP 9.9.9.9 -> 200
      const h1 = await app.inject({
        method: "GET",
        url: `/api/chat/acme/conversations/${conversationId}/messages`,
        remoteAddress: "9.9.9.9",
        headers: { "x-visitor-session": sessionToken }
      });
      expect(h1.statusCode).toBe(200);

      // 3ª requisição do IP 9.9.9.9 -> 429 RATE_LIMIT_EXCEEDED
      const h2 = await app.inject({
        method: "GET",
        url: `/api/chat/acme/conversations/${conversationId}/messages`,
        remoteAddress: "9.9.9.9",
        headers: { "x-visitor-session": sessionToken }
      });
      expect(h2.statusCode).toBe(429);
      expect(h2.json().error.code).toBe("RATE_LIMIT_EXCEEDED");
    } finally {
      await app.close();
    }
  });
});
