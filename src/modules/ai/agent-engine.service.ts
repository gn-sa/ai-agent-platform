import { z } from "zod";
import { AgentInactiveError } from "../agents/agent.errors.js";
import type { AgentService } from "../agents/agent.service.js";
import { ConversationClosedError } from "../conversations/conversation.errors.js";
import type { ConversationService } from "../conversations/conversation.service.js";
import type { ConversationMessage } from "../conversations/conversation.types.js";
import type { TenantService } from "../tenants/tenant.service.js";
import {
  ToolExecutionError,
  ToolNotFoundError,
  ToolValidationError
} from "../tools/tool.errors.js";
import type { ToolRegistry } from "../tools/tool.registry.js";
import type { ToolService } from "../tools/tool.service.js";
import {
  AIProviderError,
  AllProvidersFailedError,
  NoProviderAvailableError,
  TenantConsumptionLimitError,
  ToolCallLimitExceededError
} from "./ai.errors.js";
import type { AIService } from "./ai.service.js";
import type {
  AIConversationItem,
  AIGenerateResponse,
  AIProviderName,
  AIToolDefinition
} from "./ai.types.js";
import type { TenantQuotaLimiter } from "./tenant-quota.limiter.js";
import type { KnowledgeService } from "../knowledge/knowledge.service.js";

export interface AgentEngineOptions {
  maxToolCallsPerInteraction?: number;
  maxRequestsPerTenant?: number;
  tenantQuotaLimiter?: TenantQuotaLimiter;
  knowledgeService?: KnowledgeService;
}

export interface RunAgentTurnInput {
  tenantId: string;
  conversationId: string;
  userMessage: string;
  preferredProviders?: AIProviderName[];
}

export interface RunAgentTurnResult {
  aiPaused?: boolean;
  assistantMessage: ConversationMessage | null;
  response: AIGenerateResponse | null;
  toolExecutionsCount: number;
}

const PLAIN_TEXT_STYLE_DIRECTIVE =
  "Formato obrigatório: responda sempre em texto simples adequado para chat e WhatsApp, sem usar asteriscos (** ou *), hashtags (#) ou travessões (—).";

const DEFAULT_MAX_TOOL_CALLS = 5;

export class AgentEngineService {
  private readonly maxToolCallsPerInteraction: number;
  private readonly maxRequestsPerTenant: number | undefined;
  private readonly tenantQuotaLimiter: TenantQuotaLimiter | undefined;
  private readonly knowledgeService: KnowledgeService | undefined;
  private readonly tenantRequestCounts = new Map<string, number>();

  constructor(
    private readonly aiService: AIService,
    private readonly tenantService: TenantService,
    private readonly agentService: AgentService,
    private readonly conversationService: ConversationService,
    private readonly toolRegistry: ToolRegistry,
    private readonly toolService: ToolService,
    options: AgentEngineOptions = {}
  ) {
    this.maxToolCallsPerInteraction =
      options.maxToolCallsPerInteraction ?? DEFAULT_MAX_TOOL_CALLS;
    this.maxRequestsPerTenant = options.maxRequestsPerTenant;
    this.tenantQuotaLimiter = options.tenantQuotaLimiter;
    this.knowledgeService = options.knowledgeService;
  }

  async runTurn(input: RunAgentTurnInput): Promise<RunAgentTurnResult> {
    const tenant = await this.tenantService.resolveById(input.tenantId);

    const conversation = await this.conversationService.getConversationById(
      tenant.id,
      input.conversationId
    );

    if (conversation.status === "closed") {
      throw new ConversationClosedError(conversation.id);
    }

    const agent = await this.agentService.getAgentById(tenant.id, conversation.agentId);
    if (agent.status !== "active") {
      throw new AgentInactiveError(agent.id);
    }

    if (conversation.aiPaused) {
      await this.conversationService.addMessage({
        tenantId: tenant.id,
        conversationId: conversation.id,
        role: "user",
        content: input.userMessage
      });

      return {
        aiPaused: true,
        assistantMessage: null,
        response: null,
        toolExecutionsCount: 0
      };
    }

    if (this.tenantQuotaLimiter) {
      await this.tenantQuotaLimiter.consume(tenant.id);
    } else {
      // Controle em memória por instância do processo quando não há limiter persistente configurado.
      this.consumeTenantQuota(tenant.id);
    }

    const history = await this.conversationService.getMessages(
      tenant.id,
      conversation.id
    );

    await this.conversationService.addMessage({
      tenantId: tenant.id,
      conversationId: conversation.id,
      role: "user",
      content: input.userMessage
    });

    const tools = this.buildAuthorizedTools(agent.allowedTools);
    const retrievedChunks = this.knowledgeService
      ? await this.knowledgeService.retrieveContextForMessage(
          tenant.id,
          input.userMessage,
          4
        )
      : [];

    const baseInstructions =
      retrievedChunks.length > 0
        ? `${agent.instructions}\n\nBase de Conhecimento da Empresa (use estas informações como fonte prioritária para responder sobre produtos, preços, políticas e horários; não invente dados ausentes):\n${retrievedChunks
            .map((chunk) => `[${chunk.documentTitle}]\n${chunk.content}`)
            .join("\n\n")}`
        : agent.instructions;
    const effectiveInstructions = `${baseInstructions}\n\n${PLAIN_TEXT_STYLE_DIRECTIVE}`;

    const items: AIConversationItem[] = [
      ...history.map((msg) => ({
        role: msg.role,
        content: msg.content
      })),
      { role: "user", content: input.userMessage }
    ];

    let toolExecutionsCount = 0;

    while (true) {
      const response = await this.generateWithFallback(
        agent.model,
        effectiveInstructions,
        items,
        tools,
        input.preferredProviders
      );

      if (response.toolCalls.length === 0) {
        const assistantMessage = await this.conversationService.addMessage({
          tenantId: tenant.id,
          conversationId: conversation.id,
          role: "assistant",
          content: response.outputText
        });

        return {
          assistantMessage,
          response,
          toolExecutionsCount
        };
      }

      items.push({
        role: "assistant_tool_calls",
        toolCalls: response.toolCalls
      });

      for (const call of response.toolCalls) {
        toolExecutionsCount += 1;
        if (toolExecutionsCount > this.maxToolCallsPerInteraction) {
          throw new ToolCallLimitExceededError(this.maxToolCallsPerInteraction);
        }

        const output = await this.executeSingleToolCall(
          call.name,
          call.rawArguments,
          {
            tenantId: tenant.id,
            agentId: agent.id,
            conversationId: conversation.id
          }
        );

        items.push({
          role: "tool_result",
          callId: call.callId,
          name: call.name,
          output
        });
      }
    }
  }

  private async generateWithFallback(
    primaryModel: string,
    instructions: string,
    items: AIConversationItem[],
    tools: AIToolDefinition[],
    preferredProviders?: AIProviderName[]
  ): Promise<AIGenerateResponse> {
    try {
      return await this.aiService.generate(
        {
          model: primaryModel,
          instructions,
          items,
          ...(tools.length > 0 ? { tools } : {})
        },
        preferredProviders
      );
    } catch (error) {
      const shouldAttemptFallback =
        error instanceof AIProviderError ||
        error instanceof AllProvidersFailedError ||
        error instanceof NoProviderAvailableError;

      if (!shouldAttemptFallback) {
        throw error;
      }

      const available = this.aiService.getAvailableProviders();
      if (available.length === 0) {
        throw error;
      }

      const normalizedModel = primaryModel.trim().toLowerCase();
      const isGeminiModel = normalizedModel.startsWith("gemini-");
      const fallbackProvider: AIProviderName | undefined = isGeminiModel
        ? available.find((p) => p === "openai")
        : available.find((p) => p === "gemini");

      if (!fallbackProvider) {
        throw error;
      }

      const fallbackModel =
        fallbackProvider === "openai" ? "gpt-4o-mini" : "gemini-2.5-flash";

      console.warn(
        JSON.stringify({
          event: "ai_provider_fallback",
          primaryModel,
          fallbackProvider,
          fallbackModel,
          reason: error instanceof Error ? error.message : "Primary provider failed"
        })
      );

      return this.aiService.generate(
        {
          model: fallbackModel,
          instructions,
          items,
          ...(tools.length > 0 ? { tools } : {})
        },
        [fallbackProvider]
      );
    }
  }

  private consumeTenantQuota(tenantId: string): void {
    if (this.maxRequestsPerTenant === undefined) {
      return;
    }

    const current = this.tenantRequestCounts.get(tenantId) ?? 0;
    if (current >= this.maxRequestsPerTenant) {
      throw new TenantConsumptionLimitError(tenantId, this.maxRequestsPerTenant);
    }

    this.tenantRequestCounts.set(tenantId, current + 1);
  }

  private buildAuthorizedTools(allowedTools: readonly string[]): AIToolDefinition[] {
    if (allowedTools.length === 0) {
      return [];
    }

    const allowedSet = new Set(allowedTools);
    const registered = this.toolRegistry.list();

    return registered
      .filter((tool) => allowedSet.has(tool.name))
      .map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: z.toJSONSchema(tool.parametersSchema) as Record<string, unknown>
      }));
  }

  private async executeSingleToolCall(
    name: string,
    rawArguments: string,
    context: { tenantId: string; agentId: string; conversationId: string }
  ): Promise<string> {
    let parsedArgs: unknown;
    try {
      parsedArgs = JSON.parse(rawArguments || "{}");
    } catch {
      return JSON.stringify({ error: "Invalid JSON arguments" });
    }

    try {
      const result = await this.toolService.execute({
        name,
        rawArgs: parsedArgs,
        context
      });
      return JSON.stringify(result);
    } catch (error) {
      if (
        error instanceof ToolNotFoundError ||
        error instanceof ToolValidationError ||
        error instanceof ToolExecutionError
      ) {
        return JSON.stringify({ error: error.message });
      }

      throw error;
    }
  }
}
