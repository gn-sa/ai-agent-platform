import { describe, expect, it, vi } from "vitest";
import { AgentService } from "../agents/agent.service.js";
import { InMemoryAgentRepository } from "../agents/in-memory-agent.repository.js";
import { AgentEngineService } from "../ai/agent-engine.service.js";
import { AIService } from "../ai/ai.service.js";
import type { AIProvider } from "../ai/ai.types.js";
import { ConversationService } from "../conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "../conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationRepository } from "../conversations/in-memory-conversation.repository.js";
import { InMemoryKnowledgeRepository } from "../knowledge/in-memory-knowledge.repository.js";
import { KnowledgeService } from "../knowledge/knowledge.service.js";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import { ToolRegistry } from "../tools/tool.registry.js";
import { ToolService } from "../tools/tool.service.js";
import { InMemoryMercadoLivreRepository } from "./in-memory-mercado-livre.repository.js";
import {
  MercadoLivreService,
  sanitizePublicQuestionReply
} from "./mercado-livre.service.js";
import type { MercadoLivreClient } from "./mercado-livre.types.js";

function createTestSetup(aiReply = "Produto original com garantia de 12 meses.") {
  const tenantRepo = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepo);
  const agentRepo = new InMemoryAgentRepository();
  const agentService = new AgentService(agentRepo, tenantService);
  const convRepo = new InMemoryConversationRepository();
  const msgRepo = new InMemoryConversationMessageRepository();
  const conversationService = new ConversationService(
    convRepo,
    msgRepo,
    tenantService,
    agentService
  );
  const toolRegistry = new ToolRegistry();
  const toolService = new ToolService(toolRegistry, conversationService, agentService);
  const knowledgeService = new KnowledgeService(
    new InMemoryKnowledgeRepository(),
    tenantService
  );

  const mockProvider: AIProvider = {
    name: "openai",
    isAvailable: () => true,
    generate: vi.fn().mockResolvedValue({
      provider: "openai",
      model: "gpt-4o-mini",
      outputText: aiReply,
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
    toolService,
    { knowledgeService }
  );

  const mockClient: MercadoLivreClient = {
    exchangeCode: vi.fn().mockResolvedValue({
      accessToken: "meli-access-secret-1",
      refreshToken: "meli-refresh-secret-1",
      expiresInSeconds: 21600,
      userId: "998877"
    }),
    refreshAccessToken: vi.fn().mockResolvedValue({
      accessToken: "meli-refreshed-access-2",
      refreshToken: "meli-refreshed-refresh-2",
      expiresInSeconds: 21600
    }),
    getCurrentUser: vi.fn().mockResolvedValue({
      id: "998877",
      nickname: "LOJA_OFICIAL_ML"
    }),
    getQuestion: vi.fn().mockResolvedValue({
      id: "555666",
      text: "Qual a garantia deste produto?",
      status: "UNANSWERED",
      itemId: "MLB12345"
    }),
    answerQuestion: vi.fn().mockResolvedValue(undefined)
  };

  const repository = new InMemoryMercadoLivreRepository();
  const service = new MercadoLivreService(
    repository,
    tenantService,
    agentService,
    conversationService,
    aiService,
    agentEngineService,
    knowledgeService,
    mockClient,
    {
      clientId: "meli-client-id",
      clientSecret: "meli-client-secret",
      redirectUri: "http://localhost:3000/api/webhooks/mercadolivre/oauth/callback",
      stateSecret: "meli-test-secret",
      adminFrontendUrl: "http://localhost:3001"
    }
  );

  return {
    tenantService,
    agentService,
    knowledgeService,
    repository,
    mockClient,
    mockProvider,
    service
  };
}

describe("Mercado Livre module", () => {
  it("should handle OAuth connect-url, callback without exposing tokens, and auto-refresh expired tokens", async () => {
    const setup = createTestSetup();
    const tenant = await setup.tenantService.createTenant({
      name: "Loja ML",
      slug: "loja-ml"
    });

    const connectUrl = await setup.service.getOAuthConnectUrl(tenant.id);
    const parsed = new URL(connectUrl);
    expect(parsed.origin).toBe("https://auth.mercadolivre.com.br");
    const state = parsed.searchParams.get("state")!;
    expect(state).toBeTruthy();

    const callbackRes = await setup.service.handleOAuthCallback("ml-code-1", state);
    expect(callbackRes.redirectUrl).toContain(
      `/admin/tenants/${tenant.id}?mercadolivre=connected`
    );

    const publicIntegration = await setup.service.getTenantIntegration(tenant.id);
    expect(publicIntegration.status).toBe("connected");
    expect(publicIntegration.sellerId).toBe("998877");
    expect(publicIntegration.sellerNickname).toBe("LOJA_OFICIAL_ML");
    expect(JSON.stringify(publicIntegration)).not.toContain("meli-access-secret-1");
    expect(JSON.stringify(publicIntegration)).not.toContain("meli-refresh-secret-1");

    // Simular token prestes a expirar (expira em 1 minuto, dentro da margem de 5 min)
    const savedRecord = await setup.repository.saveTokens(tenant.id, {
      accessToken: "expiring-token",
      refreshToken: "meli-refresh-secret-1",
      tokenExpiresAt: new Date(Date.now() + 60_000)
    });
    const freshToken = await setup.service.ensureValidAccessToken(savedRecord);
    expect(freshToken).toBe("meli-refreshed-access-2");
    expect(setup.mockClient.refreshAccessToken).toHaveBeenCalledWith(
      "meli-refresh-secret-1"
    );
  });

  it("should answer public Mercado Livre questions using RAG and sanitize prohibited links/phones", async () => {
    const setup = createTestSetup(
      "Tem garantia de 12 meses! Acesse https://meusite.com.br ou chame no 11999998888 ou contato@loja.com"
    );

    const tenant = await setup.tenantService.createTenant({
      name: "Loja ML",
      slug: "loja-ml"
    });
    await setup.agentService.createAgent({
      tenantId: tenant.id,
      name: "Bot ML",
      instructions: "Ajude.",
      model: "gpt-4o-mini"
    });
    await setup.knowledgeService.createDocument(tenant.id, {
      title: "Garantia",
      content: "Todos os produtos possuem garantia de 12 meses."
    });

    const connectUrl = await setup.service.getOAuthConnectUrl(tenant.id);
    const state = new URL(connectUrl).searchParams.get("state")!;
    await setup.service.handleOAuthCallback("ml-code-1", state);

    const result = await setup.service.handleNotification({
      user_id: "998877",
      topic: "questions",
      resource: "/questions/555666"
    });

    expect(result).toEqual({ processed: true });
    expect(setup.mockClient.answerQuestion).toHaveBeenCalledTimes(1);
    const [, qId, sentText] = vi.mocked(setup.mockClient.answerQuestion).mock.calls[0];
    expect(qId).toBe("555666");
    expect(sentText).not.toContain("https://meusite.com.br");
    expect(sentText).not.toContain("11999998888");
    expect(sentText).not.toContain("contato@loja.com");

    expect(sanitizePublicQuestionReply("Veja @lojaoficial em www.exemplo.com.br")).not.toContain(
      "@lojaoficial"
    );
  });
});
