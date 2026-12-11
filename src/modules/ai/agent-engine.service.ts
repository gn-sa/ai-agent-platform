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
  skipPersistUserMessage?: boolean;
}

export interface RunAgentTurnResult {
  aiPaused?: boolean;
  assistantMessage: ConversationMessage | null;
  response: AIGenerateResponse | null;
  toolExecutionsCount: number;
}

const PLAIN_TEXT_STYLE_DIRECTIVE =
  "Formato obrigatório: responda sempre em texto simples adequado para chat e WhatsApp, sem usar asteriscos (** ou *), hashtags (#) ou travessões (—).";

const CONVERSATIONAL_PACING_DIRECTIVE =
  'Ritmo conversacional obrigatório: responda de forma curta, natural e direta como um atendente real de WhatsApp, evitando introduções longas ou floreios como "terei muito prazer em ajudar" ou "por gentileza, informe-me". Limite cada resposta a no máximo 1 a 3 frases curtas. Nunca envie listas numeradas com várias perguntas de uma vez (como "1..., 2..., 3..."). Durante a triagem, faça apenas uma pergunta por turno e aguarde a resposta do cliente antes de fazer a próxima. Quando precisar enviar duas ideias curtas seguidas (como validar o que o cliente disse e fazer a próxima pergunta), separe-as com uma linha em branco (\\n\\n) para que sejam exibidas em balões separados.';

const SCHEDULING_GUARD_DIRECTIVE =
  'Regra crítica de agendamento: é estritamente proibido inventar, supor ou fabricar links do Google Meet (meet.google.com), horários disponíveis ou confirmações de agendamento. Nunca confirme uma reunião nem forneça um link do Google Meet sem antes chamar a ferramenta schedule_meet_meeting e receber dela um retorno explícito com scheduled: true e o hangoutLink real retornado pela API do Google. Execução imediata da ferramenta (sem mensagens de espera): nunca envie mensagens dizendo "Vou verificar a disponibilidade", "Um momento enquanto consulto a agenda" ou equivalentes sem executar check_availability no mesmo turno; assim que a triagem estiver concluída (ou quando o cliente pedir uma data ou horário), chame check_availability imediatamente e responda já com o resultado real. Consulta automática do próximo dia útil: nunca insista em horários bloqueados por fim de semana, feriado, data bloqueada ou fora do expediente; se check_availability indicar que a data solicitada não possui atendimento ou horários livres (available: false, scheduled: false, OUTSIDE_BUSINESS_HOURS, agenda lotada ou suggestedNextBusinessDay), nunca pergunte "Posso verificar o próximo dia útil?" — chame check_availability imediatamente no mesmo turno para o próximo dia útil (usando suggestedNextBusinessDay quando retornado, ou a próxima data útil seguinte) e já apresente ao cliente o motivo e os horários reais disponíveis. Antes de acionar schedule_meet_meeting, colete um breve resumo da demanda/triagem conforme as regras do tenant e envie esse resumo no campo obrigatório triageSummary. Aceite áudios normalmente para tirar dúvidas e escolher datas e horários, mas sempre peça educadamente que o cliente digite por escrito o nome completo e o e-mail antes de finalizar o agendamento (se a ferramenta retornar TEXT_CONFIRMATION_REQUIRED, peça que o cliente envie esses dados por escrito). Se a ferramenta retornar connected: false ou error, informe claramente que não foi possível concluir o agendamento automático e não invente nenhum link.';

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
      if (!input.skipPersistUserMessage) {
        await this.conversationService.addMessage({
          tenantId: tenant.id,
          conversationId: conversation.id,
          role: "user",
          content: input.userMessage
        });
      }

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

    if (!input.skipPersistUserMessage) {
      await this.conversationService.addMessage({
        tenantId: tenant.id,
        conversationId: conversation.id,
        role: "user",
        content: input.userMessage
      });
    }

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
    const hasSchedulingTools = agent.allowedTools.some(
      (toolName) =>
        toolName === "check_availability" || toolName === "schedule_meet_meeting"
    );
    const effectiveInstructions = [
      baseInstructions,
      ...(hasSchedulingTools ? [SCHEDULING_GUARD_DIRECTIVE] : []),
      CONVERSATIONAL_PACING_DIRECTIVE,
      PLAIN_TEXT_STYLE_DIRECTIVE
    ].join("\n\n");

    const items: AIConversationItem[] = [
      ...history.map((msg) => ({
        role: msg.role,
        content: msg.content
      })),
      ...(input.skipPersistUserMessage
        ? []
        : [{ role: "user" as const, content: input.userMessage }])
    ];

    let toolExecutionsCount = 0;

    while (true) {
      const response = await this.aiService.generate(
        {
          model: agent.model,
          instructions: effectiveInstructions,
          items,
          ...(tools.length > 0 ? { tools } : {})
        },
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
