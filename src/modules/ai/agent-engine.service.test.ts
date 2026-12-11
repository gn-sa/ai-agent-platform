import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AgentService } from "../agents/agent.service.js";
import { InMemoryAgentRepository } from "../agents/in-memory-agent.repository.js";
import { ConversationNotFoundError } from "../conversations/conversation.errors.js";
import { ConversationService } from "../conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "../conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationRepository } from "../conversations/in-memory-conversation.repository.js";
import { InMemoryKnowledgeRepository } from "../knowledge/in-memory-knowledge.repository.js";
import { KnowledgeService } from "../knowledge/knowledge.service.js";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import { getCurrentTimeTool } from "../tools/examples/get-current-time.tool.js";
import { ToolNotAuthorizedError } from "../tools/tool.errors.js";
import { ToolRegistry } from "../tools/tool.registry.js";
import { ToolService } from "../tools/tool.service.js";
import { defineTool } from "../tools/tool.types.js";
import { AgentEngineService, type AgentEngineOptions } from "./agent-engine.service.js";
import {
  AIProviderError,
  TenantConsumptionLimitError,
  ToolCallLimitExceededError
} from "./ai.errors.js";
import { AIService } from "./ai.service.js";
import type { AIProvider } from "./ai.types.js";

function createEngineSetup(providers: AIProvider | AIProvider[], options?: AgentEngineOptions) {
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
  const aiService = new AIService(Array.isArray(providers) ? providers : [providers]);
  const engine = new AgentEngineService(
    aiService,
    tenantService,
    agentService,
    conversationService,
    toolRegistry,
    toolService,
    options
  );

  return {
    tenantService,
    agentService,
    conversationService,
    toolRegistry,
    toolService,
    engine
  };
}

describe("AgentEngineService", () => {
  it("should execute an authorized tool via ToolService and persist conversation history", async () => {
    const mockProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockResolvedValueOnce({
          provider: "openai",
          model: "gpt-4o-mini",
          outputText: "",
          toolCalls: [
            {
              callId: "call_1",
              name: "get_current_time",
              rawArguments: '{"format":"unix"}'
            }
          ]
        })
        .mockResolvedValueOnce({
          provider: "openai",
          model: "gpt-4o-mini",
          outputText: "Agora são 1796149000 em timestamp Unix.",
          toolCalls: []
        })
        .mockResolvedValueOnce({
          provider: "openai",
          model: "gpt-4o-mini",
          outputText: "Continuando a conversa normalmente.",
          toolCalls: []
        })
    };

    const { tenantService, agentService, conversationService, toolService, engine } =
      createEngineSetup(mockProvider);

    const executeSpy = vi.spyOn(toolService, "execute");

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Assistant",
      instructions: "Help the user.",
      model: "gpt-4o-mini",
      allowedTools: ["get_current_time"]
    });
    const conversation = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    const result = await engine.runTurn({
      tenantId: tenant.id,
      conversationId: conversation.id,
      userMessage: "Que horas são?"
    });

    expect(result.toolExecutionsCount).toBe(1);
    expect(result.assistantMessage?.content).toBe(
      "Agora são 1796149000 em timestamp Unix."
    );
    expect(executeSpy).toHaveBeenCalledWith({
      name: "get_current_time",
      rawArgs: { format: "unix" },
      context: {
        tenantId: tenant.id,
        agentId: agent.id,
        conversationId: conversation.id
      }
    });

    // Segunda interação continua normalmente mantendo o histórico user/assistant
    const turn2 = await engine.runTurn({
      tenantId: tenant.id,
      conversationId: conversation.id,
      userMessage: "Obrigado!"
    });

    expect(turn2.assistantMessage?.content).toBe("Continuando a conversa normalmente.");

    const thirdCallArgs = vi.mocked(mockProvider.generate).mock.calls[2]?.[0];
    expect(thirdCallArgs?.items).toEqual([
      { role: "user", content: "Que horas são?" },
      { role: "assistant", content: "Agora são 1796149000 em timestamp Unix." },
      { role: "user", content: "Obrigado!" }
    ]);
  });

  it("should not expose unauthorized tools to the provider and should reject unauthorized tool calls", async () => {
    const mockProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi.fn().mockResolvedValue({
        provider: "openai",
        model: "gpt-4o-mini",
        outputText: "",
        toolCalls: [
          {
            callId: "call_unauth",
            name: "get_current_time",
            rawArguments: '{"format":"iso"}'
          }
        ]
      })
    };

    const { tenantService, agentService, conversationService, engine } =
      createEngineSetup(mockProvider);

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });
    // Agente criado sem allowedTools (default [])
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Restricted Bot",
      instructions: "No tools allowed.",
      model: "gpt-4o-mini"
    });
    const conversation = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    await expect(
      engine.runTurn({
        tenantId: tenant.id,
        conversationId: conversation.id,
        userMessage: "Qual a hora?"
      })
    ).rejects.toThrow(ToolNotAuthorizedError);

    // Garante que nenhuma ferramenta foi apresentada ao provedor de IA
    const providerRequest = vi.mocked(mockProvider.generate).mock.calls[0]?.[0];
    expect(providerRequest?.tools).toBeUndefined();
  });

  it("should reject an agent from another tenant trying to access a tool", async () => {
    const mockProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi.fn()
    };

    const { tenantService, agentService, conversationService, toolService } =
      createEngineSetup(mockProvider);

    const tenantA = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });
    const tenantB = await tenantService.createTenant({
      id: "tenant-b",
      name: "Tenant B",
      slug: "tenant-b"
    });

    const agentA = await agentService.createAgent({
      tenantId: tenantA.id,
      name: "Agent A",
      instructions: "Help A.",
      model: "gpt-4o-mini",
      allowedTools: ["get_current_time"]
    });
    const agentB = await agentService.createAgent({
      tenantId: tenantB.id,
      name: "Agent B",
      instructions: "Help B.",
      model: "gpt-4o-mini",
      allowedTools: ["get_current_time"]
    });

    const convA = await conversationService.createConversation({
      tenantId: tenantA.id,
      agentId: agentA.id,
      channel: "web"
    });

    await expect(
      toolService.execute({
        name: "get_current_time",
        rawArgs: { format: "iso" },
        context: {
          tenantId: tenantB.id,
          agentId: agentB.id,
          conversationId: convA.id
        }
      })
    ).rejects.toThrow(ConversationNotFoundError);
  });

  it("should NOT re-execute a tool when provider fallback occurs on the following step", async () => {
    const sideEffectSpy = vi.fn().mockReturnValue({ ok: true });
    const trackedTool = defineTool({
      name: "tracked_action",
      description: "Tracked single-execution tool",
      parametersSchema: z.object({ action: z.string() }),
      execute(args) {
        return sideEffectSpy(args);
      }
    });

    const primaryProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi
        .fn()
        // Passo 1: solicita a ferramenta
        .mockResolvedValueOnce({
          provider: "openai",
          model: "gpt-4o-mini",
          outputText: "",
          toolCalls: [
            {
              callId: "call_once",
              name: "tracked_action",
              rawArguments: '{"action":"create_ticket"}'
            }
          ]
        })
        // Passo 2 (após tool_result): falha recuperável -> aciona fallback
        .mockRejectedValueOnce(
          new AIProviderError("openai", "RATE_LIMIT_ERROR", true, "Rate limit")
        )
    };

    const fallbackProvider: AIProvider = {
      name: "gemini",
      isAvailable: () => true,
      generate: vi.fn().mockResolvedValueOnce({
        provider: "gemini",
        model: "gemini-2.5-flash",
        outputText: "Ação concluída via fallback.",
        toolCalls: []
      })
    };

    const { tenantService, agentService, conversationService, toolRegistry, engine } =
      createEngineSetup([primaryProvider, fallbackProvider]);

    toolRegistry.register(trackedTool);

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Agent A",
      instructions: "Help A.",
      model: "gpt-4o-mini",
      allowedTools: ["tracked_action"]
    });
    const conversation = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    const result = await engine.runTurn({
      tenantId: tenant.id,
      conversationId: conversation.id,
      userMessage: "Executar ação"
    });

    expect(sideEffectSpy).toHaveBeenCalledTimes(1);
    expect(result.toolExecutionsCount).toBe(1);
    expect(result.response?.provider).toBe("gemini");
    expect(result.assistantMessage?.content).toBe("Ação concluída via fallback.");
  });

  it("should enforce maximum tool calls limit per interaction to prevent infinite loops", async () => {
    const infiniteToolProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi.fn().mockResolvedValue({
        provider: "openai",
        model: "gpt-4o-mini",
        outputText: "",
        toolCalls: [
          {
            callId: "call_loop",
            name: "get_current_time",
            rawArguments: '{"format":"iso"}'
          }
        ]
      })
    };

    const { tenantService, agentService, conversationService, engine } =
      createEngineSetup(infiniteToolProvider, { maxToolCallsPerInteraction: 2 });

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Assistant",
      instructions: "Help.",
      model: "gpt-4o-mini",
      allowedTools: ["get_current_time"]
    });
    const conversation = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    await expect(
      engine.runTurn({
        tenantId: tenant.id,
        conversationId: conversation.id,
        userMessage: "Loop test"
      })
    ).rejects.toThrow(ToolCallLimitExceededError);
  });

  it("should enforce per-tenant consumption limits even under simultaneous calls", async () => {
    const mockProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi.fn().mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return {
          provider: "openai",
          model: "gpt-4o-mini",
          outputText: "Resposta",
          toolCalls: []
        };
      })
    };

    const { tenantService, agentService, conversationService, engine } =
      createEngineSetup(mockProvider, { maxRequestsPerTenant: 1 });

    const tenantA = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });
    const agentA = await agentService.createAgent({
      tenantId: tenantA.id,
      name: "Agent A",
      instructions: "Help A.",
      model: "gpt-4o-mini"
    });
    const convA = await conversationService.createConversation({
      tenantId: tenantA.id,
      agentId: agentA.id,
      channel: "web"
    });

    const results = await Promise.allSettled([
      engine.runTurn({
        tenantId: tenantA.id,
        conversationId: convA.id,
        userMessage: "Simultânea 1"
      }),
      engine.runTurn({
        tenantId: tenantA.id,
        conversationId: convA.id,
        userMessage: "Simultânea 2"
      })
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      TenantConsumptionLimitError
    );
  });

  it("should inject relevant knowledge chunks into provider instructions when matched", async () => {
    const provider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi.fn().mockResolvedValue({
        provider: "openai",
        model: "gpt-4o-mini",
        outputText: "Nosso atendimento é de segunda a sexta, das 9h às 18h.",
        toolCalls: []
      })
    };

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
    const knowledgeRepo = new InMemoryKnowledgeRepository();
    const knowledgeService = new KnowledgeService(knowledgeRepo, tenantService);
    const aiService = new AIService([provider]);

    const engine = new AgentEngineService(
      aiService,
      tenantService,
      agentService,
      conversationService,
      toolRegistry,
      toolService,
      { knowledgeService }
    );

    const tenant = await tenantService.createTenant({
      name: "Empresa RAG",
      slug: "empresa-rag"
    });
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Assistente RAG",
      instructions: "Seja cordial.",
      model: "gpt-4o-mini"
    });
    await knowledgeService.createDocument(tenant.id, {
      title: "Horário de Atendimento",
      content: "Atendemos de segunda a sexta, das 9h às 18h."
    });

    const conv = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    await engine.runTurn({
      tenantId: tenant.id,
      conversationId: conv.id,
      userMessage: "Qual o horário de atendimento?"
    });

    expect(provider.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: expect.stringContaining(
          "Base de Conhecimento da Empresa (use estas informações como fonte prioritária"
        )
      })
    );
    expect(provider.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: expect.stringContaining("Atendemos de segunda a sexta, das 9h às 18h.")
      })
    );
    expect(provider.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: expect.stringContaining(
          "sem usar asteriscos (** ou *), hashtags (#) ou travessões (—)"
        )
      })
    );
  });

  it("should recover via secondary Gemini provider in AIService on transient Gemini error without OpenAI fallback", async () => {
    const failingGemini: AIProvider = {
      name: "gemini",
      isAvailable: () => true,
      supportsModel: (m) => m.startsWith("gemini-"),
      generate: vi
        .fn()
        .mockRejectedValue(
          new AIProviderError("gemini", "RATE_LIMIT_ERROR", true, "Quota exceeded")
        )
    };
    const resilientGemini: AIProvider = {
      name: "gemini-secondary",
      isAvailable: () => true,
      supportsModel: (m) => m.startsWith("gemini-"),
      generate: vi.fn().mockResolvedValue({
        provider: "gemini",
        model: "gemini-2.5-flash",
        outputText: "Respondido pelo Gemini resiliente.",
        toolCalls: []
      })
    };

    const { tenantService, agentService, conversationService, engine } =
      createEngineSetup([failingGemini, resilientGemini]);

    const tenant = await tenantService.createTenant({
      name: "Resilient Corp",
      slug: "resilient-corp"
    });
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Gemini Bot",
      instructions: "Ajude.",
      model: "gemini-2.5-flash"
    });
    const conv = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    const result = await engine.runTurn({
      tenantId: tenant.id,
      conversationId: conv.id,
      userMessage: "Olá"
    });

    expect(failingGemini.generate).toHaveBeenCalledTimes(1);
    expect(resilientGemini.generate).toHaveBeenCalledTimes(1);
    expect(result.response?.provider).toBe("gemini");
    expect(result.assistantMessage?.content).toBe("Respondido pelo Gemini resiliente.");
  });

  it("should inject immediate check_availability and automatic next-business-day directives when scheduling tools are allowed", async () => {
    const provider: AIProvider = {
      name: "gemini",
      isAvailable: () => true,
      supportsModel: (m) => m.startsWith("gemini-"),
      generate: vi.fn().mockResolvedValue({
        provider: "gemini",
        model: "gemini-2.5-flash",
        outputText: "Temos horários às 10:00.",
        toolCalls: []
      })
    };

    const { tenantService, agentService, conversationService, toolRegistry, engine } =
      createEngineSetup([provider]);

    toolRegistry.register({
      name: "check_availability",
      description: "Check calendar availability",
      parametersSchema: z.object({ date: z.string() }),
      execute: vi.fn()
    });

    const tenant = await tenantService.createTenant({
      name: "Agenda Corp",
      slug: "agenda-corp"
    });
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Agenda Bot",
      instructions: "Ajude no agendamento.",
      model: "gemini-2.5-flash",
      allowedTools: ["check_availability"]
    });
    const conv = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    await engine.runTurn({
      tenantId: tenant.id,
      conversationId: conv.id,
      userMessage: "Quero agendar amanhã"
    });

    const sentInstructions = (provider.generate as ReturnType<typeof vi.fn>).mock
      .calls[0]![0].instructions as string;
    expect(sentInstructions).toContain("sem executar check_availability no mesmo turno");
    expect(sentInstructions).toContain("Consulta automática do próximo dia útil");
    expect(sentInstructions).toContain('nunca pergunte "Posso verificar o próximo dia útil?"');
  });
});
