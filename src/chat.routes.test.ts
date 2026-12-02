import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { AgentService } from "./modules/agents/agent.service.js";
import { InMemoryAgentRepository } from "./modules/agents/in-memory-agent.repository.js";
import {
  AgentEngineService,
  type AgentEngineOptions
} from "./modules/ai/agent-engine.service.js";
import { AIProviderError } from "./modules/ai/ai.errors.js";
import { AIService } from "./modules/ai/ai.service.js";
import type { AIProvider } from "./modules/ai/ai.types.js";
import { ConversationService } from "./modules/conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "./modules/conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationRepository } from "./modules/conversations/in-memory-conversation.repository.js";
import { InMemoryTenantRepository } from "./modules/tenants/in-memory-tenant.repository.js";
import { TenantService } from "./modules/tenants/tenant.service.js";
import { getCurrentTimeTool } from "./modules/tools/examples/get-current-time.tool.js";
import { ToolRegistry } from "./modules/tools/tool.registry.js";
import { ToolService } from "./modules/tools/tool.service.js";

const TEST_ADMIN_KEY = "test-admin-key-for-chat-suite";

function createChatTestContext(provider?: AIProvider, engineOptions?: AgentEngineOptions) {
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
  const toolRegistry = new ToolRegistry();
  toolRegistry.register(getCurrentTimeTool);
  const toolService = new ToolService(toolRegistry, conversationService, agentService);

  const defaultProvider: AIProvider = provider ?? {
    name: "openai",
    isAvailable: () => true,
    generate: vi.fn().mockResolvedValue({
      provider: "openai",
      model: "gpt-4o-mini",
      outputText: "Olá! Como posso ajudar?",
      toolCalls: []
    })
  };

  const aiService = new AIService([defaultProvider]);
  const agentEngineService = new AgentEngineService(
    aiService,
    tenantService,
    agentService,
    conversationService,
    toolRegistry,
    toolService,
    engineOptions
  );

  const app = createApp({
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    adminApiKey: TEST_ADMIN_KEY
  });

  return {
    app,
    tenantService,
    agentService,
    conversationService,
    conversationRepository,
    provider: defaultProvider
  };
}

describe("Public Chat REST API", () => {
  it("should create a conversation on first message, continue it on second message, and preserve history without ADMIN_API_KEY", async () => {
    const generateMock = vi
      .fn()
      .mockResolvedValueOnce({
        provider: "openai",
        model: "gpt-4o-mini",
        outputText: "Temos planos Starter e Pro.",
        toolCalls: []
      })
      .mockResolvedValueOnce({
        provider: "openai",
        model: "gpt-4o-mini",
        outputText: "O plano Starter custa R$ 99/mês.",
        toolCalls: []
      });

    const { app, tenantService, agentService } = createChatTestContext({
      name: "openai",
      isAvailable: () => true,
      generate: generateMock
    });

    try {
      const tenant = await tenantService.createTenant({
        name: "Acme Store",
        slug: "acme-store"
      });
      await agentService.createAgent({
        tenantId: tenant.id,
        name: "Sales Bot",
        instructions: "Answer product questions.",
        model: "gpt-4o-mini"
      });

      // 1ª mensagem sem ADMIN_API_KEY -> cria conversa
      const firstRes = await app.inject({
        method: "POST",
        url: "/api/chat/acme-store/messages",
        payload: {
          message: "Olá, gostaria de conhecer os produtos."
        }
      });

      expect(firstRes.statusCode).toBe(200);
      const firstBody = firstRes.json().data;
      expect(firstBody.conversationId).toBeTruthy();
      expect(firstBody.sessionToken).toBeTruthy();
      expect(firstBody.expiresAt).toBeTruthy();
      expect(firstBody.message.role).toBe("assistant");
      expect(firstBody.message.content).toBe("Temos planos Starter e Pro.");

      // 2ª mensagem -> continua a mesma conversa com o token de sessão
      const secondRes = await app.inject({
        method: "POST",
        url: "/api/chat/acme-store/messages",
        headers: {
          "x-visitor-session": firstBody.sessionToken as string
        },
        payload: {
          message: "Quais são os preços?",
          conversationId: firstBody.conversationId
        }
      });

      expect(secondRes.statusCode).toBe(200);
      const secondBody = secondRes.json().data;
      expect(secondBody.conversationId).toBe(firstBody.conversationId);
      expect(secondBody.message.content).toBe("O plano Starter custa R$ 99/mês.");

      // Verifica que o histórico anterior foi enviado ao provider na 2ª chamada
      expect(generateMock).toHaveBeenCalledTimes(2);
      expect(generateMock.mock.calls[1]?.[0].items).toEqual([
        { role: "user", content: "Olá, gostaria de conhecer os produtos." },
        { role: "assistant", content: "Temos planos Starter e Pro." },
        { role: "user", content: "Quais são os preços?" }
      ]);

      // Rotas administrativas continuam protegidas sem API key
      const adminRes = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${tenant.id}`
      });
      expect(adminRes.statusCode).toBe(401);
      expect(adminRes.json().error.code).toBe("UNAUTHORIZED");
    } finally {
      await app.close();
    }
  });

  it("should return 404 or 403 when tenant or agent is missing or inactive", async () => {
    const { app, tenantService, agentService } = createChatTestContext();

    try {
      // Tenant inexistente -> 404
      const missingTenantRes = await app.inject({
        method: "POST",
        url: "/api/chat/unknown-tenant/messages",
        payload: { message: "Oi" }
      });
      expect(missingTenantRes.statusCode).toBe(404);
      expect(missingTenantRes.json().error.code).toBe("NOT_FOUND");

      // Tenant inativo -> 403
      await tenantService.createTenant({
        name: "Inactive Co",
        slug: "inactive-co",
        status: "inactive"
      });
      const inactiveTenantRes = await app.inject({
        method: "POST",
        url: "/api/chat/inactive-co/messages",
        payload: { message: "Oi" }
      });
      expect(inactiveTenantRes.statusCode).toBe(403);
      expect(inactiveTenantRes.json().error.code).toBe("FORBIDDEN");

      // Tenant ativo sem agente -> 404
      const tenant = await tenantService.createTenant({
        name: "No Agent Co",
        slug: "no-agent-co"
      });
      const noAgentRes = await app.inject({
        method: "POST",
        url: "/api/chat/no-agent-co/messages",
        payload: { message: "Oi" }
      });
      expect(noAgentRes.statusCode).toBe(404);
      expect(noAgentRes.json().error.code).toBe("NOT_FOUND");

      // Agente inativo -> 403
      await agentService.createAgent({
        tenantId: tenant.id,
        name: "Paused Bot",
        instructions: "Help",
        model: "gpt-4o-mini",
        status: "inactive"
      });
      const inactiveAgentRes = await app.inject({
        method: "POST",
        url: "/api/chat/no-agent-co/messages",
        payload: { message: "Oi" }
      });
      expect(inactiveAgentRes.statusCode).toBe(403);
      expect(inactiveAgentRes.json().error.code).toBe("FORBIDDEN");
    } finally {
      await app.close();
    }
  });

  it("should reject invalid payloads, tenantId/agentId injection, invalid conversationId, and closed or cross-tenant/cross-agent conversations", async () => {
    const { app, tenantService, agentService, conversationService, conversationRepository } =
      createChatTestContext();

    try {
      const tenantA = await tenantService.createTenant({
        name: "Tenant A",
        slug: "tenant-a"
      });
      const agentA = await agentService.createAgent({
        tenantId: tenantA.id,
        name: "Agent A",
        instructions: "Help A",
        model: "gpt-4o-mini"
      });
      const convA = await conversationService.createConversation({
        tenantId: tenantA.id,
        agentId: agentA.id,
        channel: "web"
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

      // Payload inválido (mensagem vazia e mensagem acima do limite) -> 400
      const emptyMsgRes = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        payload: { message: "   " }
      });
      expect(emptyMsgRes.statusCode).toBe(400);
      expect(emptyMsgRes.json().error.code).toBe("VALIDATION_ERROR");

      const tooLongMsgRes = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        payload: { message: "a".repeat(4001) }
      });
      expect(tooLongMsgRes.statusCode).toBe(400);
      expect(tooLongMsgRes.json().error.code).toBe("VALIDATION_ERROR");

      // Tentativa de enviar tenantId ou agentId no payload -> 400
      const spoofTenantRes = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        payload: { message: "Oi", tenantId: tenantB.id }
      });
      expect(spoofTenantRes.statusCode).toBe(400);
      expect(spoofTenantRes.json().error.code).toBe("VALIDATION_ERROR");

      const spoofAgentRes = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        payload: { message: "Oi", agentId: agentA.id }
      });
      expect(spoofAgentRes.statusCode).toBe(400);
      expect(spoofAgentRes.json().error.code).toBe("VALIDATION_ERROR");

      // conversationId inválido -> 400
      const invalidConvRes = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        payload: { message: "Oi", conversationId: "not-a-uuid" }
      });
      expect(invalidConvRes.statusCode).toBe(400);
      expect(invalidConvRes.json().error.code).toBe("VALIDATION_ERROR");

      // Conversa de outro tenant -> 401 UNAUTHORIZED (sessão não revela existência da conversa)
      const crossTenantRes = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-b/messages",
        payload: { message: "Oi", conversationId: convA.id }
      });
      expect(crossTenantRes.statusCode).toBe(401);
      expect(crossTenantRes.json().error.code).toBe("UNAUTHORIZED");

      // Conversa pertencente a outro agente (sem sessão válida -> 401 UNAUTHORIZED)
      const otherAgentConv = await conversationRepository.create({
        tenantId: tenantA.id,
        agentId: randomUUID(),
        channel: "web"
      });
      const crossAgentRes = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        payload: { message: "Oi", conversationId: otherAgentConv.id }
      });
      expect(crossAgentRes.statusCode).toBe(401);
      expect(crossAgentRes.json().error.code).toBe("UNAUTHORIZED");

      // Conversa encerrada -> 409 CONFLICT (com sessão válida)
      const firstMsgRes = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        payload: { message: "Abrir conversa" }
      });
      const openConvId = firstMsgRes.json().data.conversationId as string;
      const openSessionToken = firstMsgRes.json().data.sessionToken as string;

      await conversationService.closeConversation(tenantA.id, openConvId);
      const closedConvRes = await app.inject({
        method: "POST",
        url: "/api/chat/tenant-a/messages",
        headers: {
          "x-visitor-session": openSessionToken
        },
        payload: { message: "Oi", conversationId: openConvId }
      });
      expect(closedConvRes.statusCode).toBe(409);
      expect(closedConvRes.json().error.code).toBe("CONFLICT");
    } finally {
      await app.close();
    }
  });

  it("should handle provider failures without leaking sensitive details and return 429 on tenant consumption limit", async () => {
    const failingProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockRejectedValueOnce(
          new AIProviderError(
            "openai",
            "AUTHENTICATION_ERROR",
            false,
            "Incorrect API key provided: sk-secret-12345"
          )
        )
        .mockResolvedValue({
          provider: "openai",
          model: "gpt-4o-mini",
          outputText: "Ok",
          toolCalls: []
        })
    };

    const { app, tenantService, agentService } = createChatTestContext(failingProvider, {
      maxRequestsPerTenant: 2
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

      // Falha do provider -> 503 sem expor detalhes internos ou API key
      const providerErrRes = await app.inject({
        method: "POST",
        url: "/api/chat/acme/messages",
        payload: { message: "Oi" }
      });

      expect(providerErrRes.statusCode).toBe(503);
      expect(providerErrRes.json()).toEqual({
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "AI service is temporarily unavailable"
        }
      });
      expect(providerErrRes.body).not.toContain("sk-secret-12345");

      // 2ª chamada consome a cota de 2 requisições -> 200
      const okRes = await app.inject({
        method: "POST",
        url: "/api/chat/acme/messages",
        payload: { message: "Oi de novo" }
      });
      expect(okRes.statusCode).toBe(200);

      // 3ª chamada excede maxRequestsPerTenant -> 429
      const rateLimitRes = await app.inject({
        method: "POST",
        url: "/api/chat/acme/messages",
        payload: { message: "Mais uma" }
      });
      expect(rateLimitRes.statusCode).toBe(429);
      expect(rateLimitRes.json().error.code).toBe("RATE_LIMIT_EXCEEDED");
    } finally {
      await app.close();
    }
  });
});
