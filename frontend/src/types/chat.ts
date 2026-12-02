export type ChatMessageRole = "user" | "assistant";

export interface ChatMessage {
  id: string;
  role: ChatMessageRole;
  content: string;
  createdAt: string;
}

export interface StoredChatSession {
  tenantSlug: string;
  conversationId: string;
  sessionToken: string;
}

export interface SendChatMessageResponse {
  conversationId: string;
  sessionToken?: string;
  expiresAt?: string;
  message: ChatMessage;
}

export interface GetChatHistoryResponse {
  conversationId: string;
  messages: ChatMessage[];
}
