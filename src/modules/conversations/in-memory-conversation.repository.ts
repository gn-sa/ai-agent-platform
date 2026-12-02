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
      status: "open",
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
