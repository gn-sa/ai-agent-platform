import { AgentInactiveError } from "../agents/agent.errors.js";
import type { AgentService } from "../agents/agent.service.js";
import type { TenantService } from "../tenants/tenant.service.js";
import {
  ConversationClosedError,
  ConversationNotFoundError
} from "./conversation.errors.js";
import type {
  Conversation,
  ConversationMessage,
  ConversationMessageRepository,
  ConversationRepository,
  CreateConversationInput,
  MessageInputType,
  MessageRole
} from "./conversation.types.js";

export interface AddMessageInput {
  tenantId: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  inputType?: MessageInputType;
  externalMessageId?: string;
}

export class ConversationService {
  constructor(
    private readonly conversationRepository: ConversationRepository,
    private readonly messageRepository: ConversationMessageRepository,
    private readonly tenantService: TenantService,
    private readonly agentService: AgentService
  ) {}

  async createConversation(input: CreateConversationInput): Promise<Conversation> {
    await this.tenantService.resolveById(input.tenantId);
    const agent = await this.agentService.getAgentById(input.tenantId, input.agentId);

    if (agent.status !== "active") {
      throw new AgentInactiveError(agent.id);
    }

    return this.conversationRepository.create({
      tenantId: input.tenantId,
      agentId: agent.id,
      channel: input.channel,
      ...(input.visitorId ? { visitorId: input.visitorId } : {}),
      ...(input.externalContactId ? { externalContactId: input.externalContactId } : {})
    });
  }

  async findOrCreateOpenConversationForChannel(input: {
    tenantId: string;
    agentId: string;
    channel: string;
    visitorId: string;
  }): Promise<Conversation> {
    const existing = await this.conversationRepository.findLatestOpenByVisitor(
      input.tenantId,
      input.channel,
      input.visitorId
    );
    if (existing) {
      return existing;
    }

    return this.createConversation(input);
  }

  async findOrCreateOpenConversationForExternalContact(input: {
    tenantId: string;
    agentId: string;
    channel: string;
    externalContactId: string;
  }): Promise<Conversation> {
    const existing = await this.conversationRepository.findLatestOpenByExternalContact(
      input.tenantId,
      input.channel,
      input.externalContactId
    );
    if (existing) {
      return existing;
    }

    return this.createConversation({
      tenantId: input.tenantId,
      agentId: input.agentId,
      channel: input.channel,
      externalContactId: input.externalContactId
    });
  }

  async setHumanPausedUntil(
    trustedTenantId: string,
    conversationId: string,
    pausedUntil: Date | null
  ): Promise<Conversation> {
    await this.getConversationById(trustedTenantId, conversationId);
    const updated = await this.conversationRepository.setHumanPausedUntil(
      trustedTenantId,
      conversationId,
      pausedUntil
    );
    if (!updated) {
      throw new ConversationNotFoundError(conversationId);
    }

    return updated;
  }

  async getConversationById(
    trustedTenantId: string,
    conversationId: string
  ): Promise<Conversation> {
    await this.tenantService.getById(trustedTenantId);

    const conversation = await this.conversationRepository.findById(
      trustedTenantId,
      conversationId
    );
    if (!conversation) {
      throw new ConversationNotFoundError(conversationId);
    }

    return conversation;
  }

  async listConversationsByTenant(trustedTenantId: string): Promise<Conversation[]> {
    await this.tenantService.getById(trustedTenantId);
    return this.conversationRepository.findAllByTenantId(trustedTenantId);
  }

  async closeConversation(
    trustedTenantId: string,
    conversationId: string
  ): Promise<Conversation> {
    const existing = await this.getConversationById(trustedTenantId, conversationId);
    if (existing.status === "closed") {
      return existing;
    }

    const closed = await this.conversationRepository.close(
      trustedTenantId,
      conversationId
    );
    if (!closed) {
      throw new ConversationNotFoundError(conversationId);
    }

    return closed;
  }

  async requestHumanHandoff(
    trustedTenantId: string,
    conversationId: string,
    reason: string,
    summary: string
  ): Promise<Conversation> {
    await this.getConversationById(trustedTenantId, conversationId);
    const updated = await this.conversationRepository.requestHandoff(
      trustedTenantId,
      conversationId,
      reason,
      summary
    );
    if (!updated) {
      throw new ConversationNotFoundError(conversationId);
    }

    return updated;
  }

  async resumeAi(conversationId: string): Promise<Conversation> {
    const updated = await this.conversationRepository.resumeAiById(conversationId);
    if (!updated) {
      throw new ConversationNotFoundError(conversationId);
    }

    return updated;
  }

  async addMessage(input: AddMessageInput): Promise<ConversationMessage> {
    const conversation = await this.getConversationById(
      input.tenantId,
      input.conversationId
    );

    if (conversation.status === "closed") {
      throw new ConversationClosedError(conversation.id);
    }

    return this.messageRepository.create({
      conversationId: conversation.id,
      tenantId: conversation.tenantId,
      role: input.role,
      content: input.content,
      ...(input.inputType ? { inputType: input.inputType } : {}),
      ...(input.externalMessageId ? { externalMessageId: input.externalMessageId } : {})
    });
  }

  async findMessageByExternalId(
    trustedTenantId: string,
    externalMessageId: string
  ): Promise<ConversationMessage | null> {
    return this.messageRepository.findByExternalMessageId(
      trustedTenantId,
      externalMessageId
    );
  }

  async getMessages(
    trustedTenantId: string,
    conversationId: string
  ): Promise<ConversationMessage[]> {
    await this.getConversationById(trustedTenantId, conversationId);
    return this.messageRepository.findByConversationId(trustedTenantId, conversationId);
  }
}
