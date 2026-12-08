import type { PrismaClient } from "../../generated/prisma/client.js";
import type {
  ConversationMessage,
  ConversationMessageRepository,
  CreateConversationMessageInput
} from "./conversation.types.js";

export class PrismaConversationMessageRepository
  implements ConversationMessageRepository
{
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: CreateConversationMessageInput): Promise<ConversationMessage> {
    return this.prisma.conversationMessage.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        conversationId: input.conversationId,
        tenantId: input.tenantId,
        role: input.role,
        content: input.content,
        inputType: input.inputType ?? "text",
        ...(input.externalMessageId ? { externalMessageId: input.externalMessageId } : {})
      }
    });
  }

  async findByExternalMessageId(
    tenantId: string,
    externalMessageId: string
  ): Promise<ConversationMessage | null> {
    return this.prisma.conversationMessage.findFirst({
      where: {
        tenantId,
        externalMessageId
      }
    });
  }

  async findByConversationId(
    tenantId: string,
    conversationId: string
  ): Promise<ConversationMessage[]> {
    return this.prisma.conversationMessage.findMany({
      where: {
        tenantId,
        conversationId
      },
      orderBy: { createdAt: "asc" }
    });
  }
}
