export type ConversationStatus = "open" | "closed";

export interface Conversation {
  id: string;
  tenantId: string;
  agentId: string;
  channel: string;
  status: ConversationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateConversationInput {
  id?: string;
  tenantId: string;
  agentId: string;
  channel: string;
}

export type MessageRole = "user" | "assistant";

export interface ConversationMessage {
  id: string;
  conversationId: string;
  tenantId: string;
  role: MessageRole;
  content: string;
  createdAt: Date;
}

export interface CreateConversationMessageInput {
  id?: string;
  conversationId: string;
  tenantId: string;
  role: MessageRole;
  content: string;
}

export interface ConversationRepository {
  create(input: CreateConversationInput): Promise<Conversation>;
  findById(tenantId: string, conversationId: string): Promise<Conversation | null>;
  findAllByTenantId(tenantId: string): Promise<Conversation[]>;
  close(tenantId: string, conversationId: string): Promise<Conversation | null>;
}

export interface ConversationMessageRepository {
  create(input: CreateConversationMessageInput): Promise<ConversationMessage>;
  findByConversationId(
    tenantId: string,
    conversationId: string
  ): Promise<ConversationMessage[]>;
}
