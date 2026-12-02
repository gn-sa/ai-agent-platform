export class ConversationNotFoundError extends Error {
  constructor(conversationId: string) {
    super(`Conversation not found: ${conversationId}`);
    this.name = "ConversationNotFoundError";
  }
}

export class ConversationClosedError extends Error {
  constructor(conversationId: string) {
    super(`Conversation is closed: ${conversationId}`);
    this.name = "ConversationClosedError";
  }
}
