import { AgentInactiveError } from "../agents/agent.errors.js";
import type { AgentService } from "../agents/agent.service.js";
import { ConversationClosedError } from "../conversations/conversation.errors.js";
import type { ConversationService } from "../conversations/conversation.service.js";
import {
  InvalidToolContextError,
  ToolExecutionError,
  ToolNotAuthorizedError,
  ToolNotFoundError,
  ToolValidationError
} from "./tool.errors.js";
import type { ToolRegistry } from "./tool.registry.js";
import type { ToolExecutionContext } from "./tool.types.js";

export interface ExecuteToolInput {
  name: string;
  rawArgs: unknown;
  context: ToolExecutionContext;
}

export class ToolService {
  constructor(
    private readonly registry: ToolRegistry,
    private readonly conversationService: ConversationService,
    private readonly agentService: AgentService
  ) {}

  async execute(input: ExecuteToolInput): Promise<unknown> {
    const conversation = await this.conversationService.getConversationById(
      input.context.tenantId,
      input.context.conversationId
    );

    if (conversation.status === "closed") {
      throw new ConversationClosedError(conversation.id);
    }

    if (conversation.agentId !== input.context.agentId) {
      throw new InvalidToolContextError(
        `Agent "${input.context.agentId}" does not match conversation "${conversation.id}"`
      );
    }

    const agent = await this.agentService.getAgentById(
      conversation.tenantId,
      conversation.agentId
    );

    if (agent.status !== "active") {
      throw new AgentInactiveError(agent.id);
    }

    if (!agent.allowedTools.includes(input.name)) {
      throw new ToolNotAuthorizedError(input.name, agent.id);
    }

    const tool = this.registry.get(input.name);
    if (!tool) {
      throw new ToolNotFoundError(input.name);
    }

    const parsed = tool.parametersSchema.safeParse(input.rawArgs);
    if (!parsed.success) {
      throw new ToolValidationError(input.name, parsed.error.flatten());
    }

    const trustedContext: ToolExecutionContext = Object.freeze({
      tenantId: conversation.tenantId,
      agentId: conversation.agentId,
      conversationId: conversation.id,
      channel: conversation.channel
    });

    try {
      return await tool.execute(parsed.data, trustedContext);
    } catch (error) {
      throw new ToolExecutionError(input.name, error);
    }
  }
}
