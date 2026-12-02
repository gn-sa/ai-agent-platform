export interface ConversationSession {
  id: string;
  conversationId: string;
  tenantId: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface CreateConversationSessionInput {
  conversationId: string;
  tenantId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface ConversationSessionRepository {
  create(input: CreateConversationSessionInput): Promise<ConversationSession>;
  findByTokenHash(
    tenantId: string,
    conversationId: string,
    tokenHash: string
  ): Promise<ConversationSession | null>;
}
