import { randomUUID } from "node:crypto";
import type {
  Conversation,
  ConversationRepository,
  CreateConversationInput
} from "./conversation.types.js";

export class InMemoryConversationRepository implements ConversationRepository {
  private readonly conversationsById = new Map<string, Conversation>();

  async create(input: CreateConversationInput): Promise<Conversation> {
    const id = input.id ?? randomUUID();
    const now = new Date();

    const conversation: Conversation = {
      id,
      tenantId: input.tenantId,
      agentId: input.agentId,
      channel: input.channel,
      visitorId: input.visitorId ?? null,
      externalContactId: input.externalContactId ?? null,
      status: "open",
      aiPaused: false,
      humanPausedUntil: null,
      handoffRequestedAt: null,
      handoffReason: null,
      handoffSummary: null,
      createdAt: now,
      updatedAt: now
    };

    this.conversationsById.set(conversation.id, conversation);
    return conversation;
  }

  async findById(tenantId: string, conversationId: string): Promise<Conversation | null> {
    const conversation = this.conversationsById.get(conversationId);
    if (!conversation || conversation.tenantId !== tenantId) {
      return null;
    }

    return conversation;
  }

  async findAllByTenantId(tenantId: string): Promise<Conversation[]> {
    const results: Conversation[] = [];

    for (const conversation of this.conversationsById.values()) {
      if (conversation.tenantId === tenantId) {
        results.push(conversation);
      }
    }

    return results;
  }

  async findLatestOpenByVisitor(
    tenantId: string,
    channel: string,
    visitorId: string
  ): Promise<Conversation | null> {
    const matches: Conversation[] = [];

    for (const conversation of this.conversationsById.values()) {
      if (
        conversation.tenantId === tenantId &&
        conversation.channel === channel &&
        conversation.visitorId === visitorId &&
        conversation.status === "open"
      ) {
        matches.push(conversation);
      }
    }

    matches.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matches[0] ?? null;
  }

  async findLatestOpenByExternalContact(
    tenantId: string,
    channel: string,
    externalContactId: string
  ): Promise<Conversation | null> {
    const matches: Conversation[] = [];

    for (const conversation of this.conversationsById.values()) {
      if (
        conversation.tenantId === tenantId &&
        conversation.channel === channel &&
        conversation.externalContactId === externalContactId &&
        conversation.status === "open"
      ) {
        matches.push(conversation);
      }
    }

    matches.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matches[0] ?? null;
  }

  async setHumanPausedUntil(
    tenantId: string,
    conversationId: string,
    pausedUntil: Date | null
  ): Promise<Conversation | null> {
    const existing = await this.findById(tenantId, conversationId);
    if (!existing) {
      return null;
    }

    const updated: Conversation = {
      ...existing,
      humanPausedUntil: pausedUntil,
      updatedAt: new Date()
    };

    this.conversationsById.set(updated.id, updated);
    return updated;
  }

  async requestHandoff(
    tenantId: string,
    conversationId: string,
    reason: string,
    summary: string
  ): Promise<Conversation | null> {
    const existing = await this.findById(tenantId, conversationId);
    if (!existing) {
      return null;
    }

    const updated: Conversation = {
      ...existing,
      aiPaused: true,
      handoffRequestedAt: new Date(),
      handoffReason: reason,
      handoffSummary: summary,
      updatedAt: new Date()
    };

    this.conversationsById.set(updated.id, updated);
    return updated;
  }

  async resumeAiById(conversationId: string): Promise<Conversation | null> {
    const existing = this.conversationsById.get(conversationId);
    if (!existing) {
      return null;
    }

    const updated: Conversation = {
      ...existing,
      aiPaused: false,
      updatedAt: new Date()
    };

    this.conversationsById.set(updated.id, updated);
    return updated;
  }

  async close(tenantId: string, conversationId: string): Promise<Conversation | null> {
    const existing = await this.findById(tenantId, conversationId);
    if (!existing) {
      return null;
    }

    const closed: Conversation = {
      ...existing,
      status: "closed",
      updatedAt: new Date()
    };

    this.conversationsById.set(closed.id, closed);
    return closed;
  }
}
