import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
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
import { getCurrentTimeTool } from "./modules/tools/examples/get-current-time.tool.js";
import { ToolRegistry } from "./modules/tools/tool.registry.js";
import { ToolService } from "./modules/tools/tool.service.js";
import { defineTool } from "./modules/tools/tool.types.js";
import { InMemoryIpRateLimiter } from "./shared/http/rate-limit.js";

const TEST_ADMIN_KEY = "test-admin-key-agent-mgmt";
const ADMIN_HEADERS = { "x-admin-api-key": TEST_ADMIN_KEY };

function createManagementTestContext(provider?: AIProvider) {
  const tenantRepository = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepository);
  const toolRegistry = new ToolRegistry();
  toolRegistry.register(getCurrentTimeTool);
  toolRegistry.register(
    defineTool({
      name: "echo_status",
      description: "Returns a simple status string.",
      parametersSchema: z.object({ label: z.string() }),
      execute(args) {
        return { label: args.label };
      }
    })
  );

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
  const sessionService = new ConversationSessionService(sessionRepository);
  const lockManager = new InMemoryConversationLockManager();
  const chatRateLimiter = new InMemoryIpRateLimiter({
    maxRequests: 60,
    windowSeconds: 60
  });
  const toolService = new ToolService(toolRegistry, conversationService, agentService);

  const mockProvider: AIProvider = provider ?? {
    name: "openai",
    isAvailable: () => true,
    generate: vi.fn().mockResolvedValue({
      provider: "openai",
      model: "gpt-4o-mini",
      outputText: "OK",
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
    adminApiKey: TEST_ADMIN_KEY
  });

  return { app, mockProvider };
}

describe("Stage 12 — Agent Configuration & Management API", () => {
  it("should create, retrieve individually, partially update (instructions, model, allowedTools, status), and preserve unsent fields", async () => {
    const { app } = createManagementTestContext();

    try {
      const tenantRes = await app.inject({
        method: "POST",
        url: "/api/admin/tenants",
        headers: ADMIN_HEADERS,
        payload: { name: "Acme", slug: "acme" }
      });
      const tenantId = tenantRes.json().data.id as string;

      // 1. Criar agente (sem allowedTools -> deny-by-default [])
      const createRes = await app.inject({
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/agents`,
        headers: ADMIN_HEADERS,
        payload: {
          name: "Support Bot",
          instructions: "Be polite and concise.",
          model: "gpt-4o-mini"
        }
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json().data;
      expect(created.allowedTools).toEqual([]);
      expect(created.status).toBe("active");

      // 2. Consultar configuração individual
      const getByIdRes = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/agents/${created.id}`,
        headers: ADMIN_HEADERS
      });
      expect(getByIdRes.statusCode).toBe(200);
      expect(getByIdRes.json().data).toEqual(created);

      // 3. Atualizar instruções (preserva nome, modelo, allowedTools, status)
      const patchInstrRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${created.id}`,
        headers: ADMIN_HEADERS,
        payload: { instructions: "Answer in Portuguese." }
      });
      expect(patchInstrRes.statusCode).toBe(200);
      expect(patchInstrRes.json().data.instructions).toBe("Answer in Portuguese.");
      expect(patchInstrRes.json().data.name).toBe("Support Bot");
      expect(patchInstrRes.json().data.model).toBe("gpt-4o-mini");

      // 4. Atualizar modelo
      const patchModelRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${created.id}`,
        headers: ADMIN_HEADERS,
        payload: { model: "gpt-4.1-mini" }
      });
      expect(patchModelRes.statusCode).toBe(200);
      expect(patchModelRes.json().data.model).toBe("gpt-4.1-mini");
      expect(patchModelRes.json().data.instructions).toBe("Answer in Portuguese.");

      // 5. Atualizar ferramentas permitidas (com deduplicação)
      const patchToolsRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${created.id}`,
        headers: ADMIN_HEADERS,
        payload: {
          allowedTools: ["get_current_time", "echo_status", "get_current_time"]
        }
      });
      expect(patchToolsRes.statusCode).toBe(200);
      expect(patchToolsRes.json().data.allowedTools).toEqual([
        "get_current_time",
        "echo_status"
      ]);

      // 6. Desativar e reativar agente
      const deactivateRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${created.id}`,
        headers: ADMIN_HEADERS,
        payload: { status: "inactive" }
      });
      expect(deactivateRes.statusCode).toBe(200);
      expect(deactivateRes.json().data.status).toBe("inactive");
      expect(deactivateRes.json().data.allowedTools).toEqual([
        "get_current_time",
        "echo_status"
      ]);

      const activateRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${created.id}`,
        headers: ADMIN_HEADERS,
        payload: { status: "active" }
      });
      expect(activateRes.statusCode).toBe(200);
      expect(activateRes.json().data.status).toBe("active");
    } finally {
      await app.close();
    }
  });

  it("should reject unregistered tools, invalid payloads, tenantId in body, cross-tenant access, and unauthenticated requests", async () => {
    const { app } = createManagementTestContext();

    try {
      const tenantARes = await app.inject({
        method: "POST",
        url: "/api/admin/tenants",
        headers: ADMIN_HEADERS,
        payload: { name: "Tenant A", slug: "tenant-a" }
      });
      const tenantAId = tenantARes.json().data.id as string;

      const tenantBRes = await app.inject({
        method: "POST",
        url: "/api/admin/tenants",
        headers: ADMIN_HEADERS,
        payload: { name: "Tenant B", slug: "tenant-b" }
      });
      const tenantBId = tenantBRes.json().data.id as string;

      // Rejeitar ferramenta inexistente na criação
      const badCreateToolRes = await app.inject({
        method: "POST",
        url: `/api/admin/tenants/${tenantAId}/agents`,
        headers: ADMIN_HEADERS,
        payload: {
          name: "Bot",
          instructions: "Help",
          model: "gpt-4o-mini",
          allowedTools: ["non_existent_tool"]
        }
      });
      expect(badCreateToolRes.statusCode).toBe(400);
      expect(badCreateToolRes.json().error.code).toBe("VALIDATION_ERROR");

      // Criar agente válido
      const createRes = await app.inject({
        method: "POST",
        url: `/api/admin/tenants/${tenantAId}/agents`,
        headers: ADMIN_HEADERS,
        payload: {
          name: "Bot A",
          instructions: "Help A",
          model: "gpt-4o-mini"
        }
      });
      const agentAId = createRes.json().data.id as string;

      // Rejeitar ferramenta inexistente na atualização
      const badPatchToolRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantAId}/agents/${agentAId}`,
        headers: ADMIN_HEADERS,
        payload: { allowedTools: ["fake_tool"] }
      });
      expect(badPatchToolRes.statusCode).toBe(400);
      expect(badPatchToolRes.json().error.code).toBe("VALIDATION_ERROR");

      // Rejeitar instruções vazias e excessivamente grandes
      const emptyInstrRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantAId}/agents/${agentAId}`,
        headers: ADMIN_HEADERS,
        payload: { instructions: "   " }
      });
      expect(emptyInstrRes.statusCode).toBe(400);

      const hugeInstrRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantAId}/agents/${agentAId}`,
        headers: ADMIN_HEADERS,
        payload: { instructions: "x".repeat(16001) }
      });
      expect(hugeInstrRes.statusCode).toBe(400);

      // Rejeitar tenantId no payload
      const spoofRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantAId}/agents/${agentAId}`,
        headers: ADMIN_HEADERS,
        payload: { tenantId: randomUUID(), name: "Spoof" }
      });
      expect(spoofRes.statusCode).toBe(400);

      // Rejeitar consulta e alteração por outro tenant
      const crossGetRes = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${tenantBId}/agents/${agentAId}`,
        headers: ADMIN_HEADERS
      });
      expect(crossGetRes.statusCode).toBe(404);

      const crossPatchRes = await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantBId}/agents/${agentAId}`,
        headers: ADMIN_HEADERS,
        payload: { name: "Hijacked" }
      });
      expect(crossPatchRes.statusCode).toBe(404);

      // Garantir proteção por ADMIN_API_KEY no novo endpoint GET individual
      const unauthRes = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${tenantAId}/agents/${agentAId}`
      });
      expect(unauthRes.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it("should make AgentEngineService use updated agent configuration (instructions, model, allowedTools, status)", async () => {
    const generateMock = vi.fn().mockResolvedValue({
      provider: "openai",
      model: "gpt-4.1-mini",
      outputText: "Updated response",
      toolCalls: []
    });

    const { app } = createManagementTestContext({
      name: "openai",
      isAvailable: () => true,
      generate: generateMock
    });

    try {
      const tenantRes = await app.inject({
        method: "POST",
        url: "/api/admin/tenants",
        headers: ADMIN_HEADERS,
        payload: { name: "Acme", slug: "acme" }
      });
      const tenantId = tenantRes.json().data.id as string;

      const agentRes = await app.inject({
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/agents`,
        headers: ADMIN_HEADERS,
        payload: {
          name: "Bot",
          instructions: "Initial instructions",
          model: "gpt-4o-mini"
        }
      });
      const agentId = agentRes.json().data.id as string;

      // Atualiza configuração via API admin
      await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${agentId}`,
        headers: ADMIN_HEADERS,
        payload: {
          instructions: "New custom instructions",
          model: "gpt-4.1-mini",
          allowedTools: ["get_current_time"]
        }
      });

      // Envia mensagem pelo chat público -> deve usar nova configuração
      const chatRes = await app.inject({
        method: "POST",
        url: "/api/chat/acme/messages",
        payload: { message: "Olá!" }
      });
      expect(chatRes.statusCode).toBe(200);
      expect(generateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          model: "gpt-4.1-mini",
          instructions: expect.stringContaining("New custom instructions"),
          tools: [
            expect.objectContaining({
              name: "get_current_time"
            })
          ]
        })
      );

      // Desativa o agente -> chat público deve retornar 403
      await app.inject({
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${agentId}`,
        headers: ADMIN_HEADERS,
        payload: { status: "inactive" }
      });

      const inactiveChatRes = await app.inject({
        method: "POST",
        url: "/api/chat/acme/messages",
        payload: { message: "Olá?" }
      });
      expect(inactiveChatRes.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });
});
