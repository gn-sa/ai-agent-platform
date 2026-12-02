import { randomUUID } from "node:crypto";
import type {
  ConversationSession,
  ConversationSessionRepository,
  CreateConversationSessionInput
} from "./conversation-session.types.js";

export class InMemoryConversationSessionRepository
  implements ConversationSessionRepository
{
  private readonly sessionsByHash = new Map<string, ConversationSession>();

  async create(input: CreateConversationSessionInput): Promise<ConversationSession> {
    const session: ConversationSession = {
      id: randomUUID(),
      conversationId: input.conversationId,
      tenantId: input.tenantId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      createdAt: new Date()
    };

    this.sessionsByHash.set(session.tokenHash, session);
    return session;
  }

  async findByTokenHash(
    tenantId: string,
    conversationId: string,
    tokenHash: string
  ): Promise<ConversationSession | null> {
    const session = this.sessionsByHash.get(tokenHash);
    if (
      !session ||
      session.tenantId !== tenantId ||
      session.conversationId !== conversationId
    ) {
      return null;
    }

    return session;
  }
}
