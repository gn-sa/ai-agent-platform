import type { Pool } from "pg";

export class ConversationBusyError extends Error {
  constructor(conversationId: string) {
    super(`Conversation is currently processing another message: ${conversationId}`);
    this.name = "ConversationBusyError";
  }
}

export interface ConversationLockManager {
  acquire(conversationId: string): Promise<() => Promise<void>>;
}

export class InMemoryConversationLockManager implements ConversationLockManager {
  private readonly activeLocks = new Set<string>();

  async acquire(conversationId: string): Promise<() => Promise<void>> {
    if (this.activeLocks.has(conversationId)) {
      throw new ConversationBusyError(conversationId);
    }

    this.activeLocks.add(conversationId);
    let released = false;

    return async () => {
      if (!released) {
        released = true;
        this.activeLocks.delete(conversationId);
      }
    };
  }
}

export class PostgresConversationLockManager implements ConversationLockManager {
  constructor(private readonly pool: Pool) {}

  async acquire(conversationId: string): Promise<() => Promise<void>> {
    const client = await this.pool.connect();

    try {
      const result = await client.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(hashtext($1)) AS acquired",
        [conversationId]
      );

      if (!result.rows[0]?.acquired) {
        client.release();
        throw new ConversationBusyError(conversationId);
      }
    } catch (error) {
      if (!(error instanceof ConversationBusyError)) {
        client.release();
      }
      throw error;
    }

    let released = false;

    return async () => {
      if (released) {
        return;
      }
      released = true;

      try {
        await client.query("SELECT pg_advisory_unlock(hashtext($1))", [conversationId]);
      } finally {
        client.release();
      }
    };
  }
}
