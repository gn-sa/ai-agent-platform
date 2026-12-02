import { createHash, randomBytes } from "node:crypto";
import { UnauthorizedError } from "../../shared/http/admin-auth.js";
import type { ConversationSessionRepository } from "./conversation-session.types.js";

export interface ConversationSessionServiceOptions {
  ttlSeconds?: number;
  now?: () => number;
}

export interface CreatedVisitorSession {
  sessionToken: string;
  expiresAt: Date;
}

const DEFAULT_SESSION_TTL_SECONDS = 86400;

export class ConversationSessionService {
  private readonly ttlSeconds: number;
  private readonly now: () => number;

  constructor(
    private readonly repository: ConversationSessionRepository,
    options: ConversationSessionServiceOptions = {}
  ) {
    this.ttlSeconds = options.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
    this.now = options.now ?? (() => Date.now());
  }

  async createSession(
    tenantId: string,
    conversationId: string
  ): Promise<CreatedVisitorSession> {
    const sessionToken = randomBytes(32).toString("base64url");
    const tokenHash = this.hashToken(sessionToken);
    const expiresAt = new Date(this.now() + this.ttlSeconds * 1000);

    await this.repository.create({
      tenantId,
      conversationId,
      tokenHash,
      expiresAt
    });

    return {
      sessionToken,
      expiresAt
    };
  }

  async validateSession(
    tenantId: string,
    conversationId: string,
    rawToken: string | undefined
  ): Promise<void> {
    const trimmed = rawToken?.trim() ?? "";
    if (trimmed.length === 0) {
      throw new UnauthorizedError("Unauthorized");
    }

    const tokenHash = this.hashToken(trimmed);
    const session = await this.repository.findByTokenHash(
      tenantId,
      conversationId,
      tokenHash
    );

    if (!session || session.expiresAt.getTime() <= this.now()) {
      throw new UnauthorizedError("Unauthorized");
    }
  }

  private hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }
}
