import type { PrismaClient } from "../../generated/prisma/client.js";
import type {
  ConversationSession,
  ConversationSessionRepository,
  CreateConversationSessionInput
} from "./conversation-session.types.js";

export class PrismaConversationSessionRepository
  implements ConversationSessionRepository
{
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: CreateConversationSessionInput): Promise<ConversationSession> {
    return this.prisma.conversationSession.create({
      data: {
        conversationId: input.conversationId,
        tenantId: input.tenantId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt
      }
    });
  }

  async findByTokenHash(
    tenantId: string,
    conversationId: string,
    tokenHash: string
  ): Promise<ConversationSession | null> {
    return this.prisma.conversationSession.findFirst({
      where: {
        tenantId,
        conversationId,
        tokenHash
      }
    });
  }
}
