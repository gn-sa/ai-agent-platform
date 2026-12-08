import { randomUUID } from "node:crypto";
import type {
  ConversationMessage,
  ConversationMessageRepository,
  CreateConversationMessageInput
} from "./conversation.types.js";

export class InMemoryConversationMessageRepository
  implements ConversationMessageRepository
{
  private readonly messagesByConversationId = new Map<string, ConversationMessage[]>();

  async create(input: CreateConversationMessageInput): Promise<ConversationMessage> {
    const message: ConversationMessage = {
      id: input.id ?? randomUUID(),
      conversationId: input.conversationId,
      tenantId: input.tenantId,
      role: input.role,
      content: input.content,
      inputType: input.inputType ?? "text",
      externalMessageId: input.externalMessageId ?? null,
      createdAt: new Date()
    };

    const existing = this.messagesByConversationId.get(input.conversationId) ?? [];
    existing.push(message);
    this.messagesByConversationId.set(input.conversationId, existing);

    return message;
  }

  async findByExternalMessageId(
    tenantId: string,
    externalMessageId: string
  ): Promise<ConversationMessage | null> {
    for (const messages of this.messagesByConversationId.values()) {
      for (const message of messages) {
        if (
          message.tenantId === tenantId &&
          message.externalMessageId === externalMessageId
        ) {
          return message;
        }
      }
    }

    return null;
  }

  async findByConversationId(
    tenantId: string,
    conversationId: string
  ): Promise<ConversationMessage[]> {
    const messages = this.messagesByConversationId.get(conversationId) ?? [];

    return messages
      .filter((message) => message.tenantId === tenantId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }
}
