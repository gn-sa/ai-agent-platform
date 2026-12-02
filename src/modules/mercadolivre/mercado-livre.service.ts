import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { AgentService } from "../agents/agent.service.js";
import type { AgentEngineService } from "../ai/agent-engine.service.js";
import type { AIService } from "../ai/ai.service.js";
import type { ConversationService } from "../conversations/conversation.service.js";
import type { KnowledgeService } from "../knowledge/knowledge.service.js";
import type { TenantService } from "../tenants/tenant.service.js";
import {
  MercadoLivreOAuthNotConfiguredError,
  MercadoLivreOAuthStateError
} from "./mercado-livre.errors.js";
import type {
  MercadoLivreClient,
  MercadoLivreIntegrationStatus,
  MercadoLivreRepository,
  PublicTenantMercadoLivreIntegration,
  TenantMercadoLivreIntegration,
  UpdateTenantMercadoLivreInput
} from "./mercado-livre.types.js";

export interface MercadoLivreServiceConfig {
  clientId?: string | undefined;
  clientSecret?: string | undefined;
  redirectUri?: string | undefined;
  stateSecret?: string | undefined;
  adminFrontendUrl?: string | undefined;
}

const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;
const MAX_MELI_ANSWER_LENGTH = 2000;

export function sanitizePublicQuestionReply(rawText: string): string {
  const sanitized = rawText
    .replace(/https?:\/\/\S+/gi, "[removido]")
    .replace(/\bwww\.\S+/gi, "[removido]")
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, "[removido]")
    .replace(
      /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com\.br|com|net|org|io|app|br)\b/gi,
      "[removido]"
    )
    .replace(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2}\)?[\s.-]?)?\d{4,5}[\s.-]?\d{4}\b/g, "[removido]")
    .replace(/@[a-z0-9_.]{2,}/gi, "[removido]")
    .replace(/\s{2,}/g, " ")
    .trim();

  return sanitized.slice(0, MAX_MELI_ANSWER_LENGTH);
}

export class MercadoLivreService {
  private readonly stateSecret: string;
  private readonly adminFrontendUrl: string;

  constructor(
    private readonly repository: MercadoLivreRepository,
    private readonly tenantService: TenantService,
    private readonly agentService: AgentService,
    private readonly conversationService: ConversationService,
    private readonly aiService: AIService,
    private readonly agentEngineService: AgentEngineService,
    private readonly knowledgeService: KnowledgeService,
    private readonly client: MercadoLivreClient,
    private readonly config: MercadoLivreServiceConfig = {}
  ) {
    this.stateSecret = createHash("sha256")
      .update(`meli-oauth-state:${config.stateSecret ?? "dev-fallback-secret"}`)
      .digest("hex");
    this.adminFrontendUrl = (config.adminFrontendUrl ?? "http://localhost:3001").replace(
      /\/+$/,
      ""
    );
  }

  isOAuthConfigured(): boolean {
    return Boolean(
      this.config.clientId?.trim() &&
        this.config.clientSecret?.trim() &&
        this.config.redirectUri?.trim()
    );
  }

  private toPublic(
    tenantId: string,
    record: TenantMercadoLivreIntegration | null
  ): PublicTenantMercadoLivreIntegration {
    return {
      tenantId,
      status:
        record?.status === "connected"
          ? ("connected" as MercadoLivreIntegrationStatus)
          : "disconnected",
      sellerId: record?.sellerId ?? null,
      sellerNickname: record?.sellerNickname ?? null,
      autoReplyQuestions: record?.autoReplyQuestions ?? true,
      autoReplyMessages: record?.autoReplyMessages ?? true,
      oauthConfigured: this.isOAuthConfigured(),
      updatedAt: record?.updatedAt ?? null
    };
  }

  async getTenantIntegration(
    tenantId: string
  ): Promise<PublicTenantMercadoLivreIntegration> {
    await this.tenantService.getById(tenantId);
    const record = await this.repository.findByTenantId(tenantId);
    return this.toPublic(tenantId, record);
  }

  async updateTenantIntegration(
    tenantId: string,
    input: UpdateTenantMercadoLivreInput
  ): Promise<PublicTenantMercadoLivreIntegration> {
    await this.tenantService.getById(tenantId);
    const updated = await this.repository.upsertConfig(tenantId, input);
    return this.toPublic(tenantId, updated);
  }

  private signState(tenantId: string): string {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + 600;
    const encoded = Buffer.from(
      JSON.stringify({ tenantId, iat, exp }),
      "utf8"
    ).toString("base64url");
    const sig = createHmac("sha256", this.stateSecret)
      .update(encoded)
      .digest("base64url");
    return `${encoded}.${sig}`;
  }

  private verifyState(state: string): string {
    const parts = state.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new MercadoLivreOAuthStateError();
    }

    const [encoded, providedSig] = parts;
    const expectedSig = createHmac("sha256", this.stateSecret)
      .update(encoded)
      .digest("base64url");

    const bufA = Buffer.from(providedSig, "utf8");
    const bufB = Buffer.from(expectedSig, "utf8");
    if (bufA.length !== bufB.length || !timingSafeEqual(bufA, bufB)) {
      throw new MercadoLivreOAuthStateError();
    }

    try {
      const payload = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8")
      ) as { tenantId?: string; exp?: number };

      const now = Math.floor(Date.now() / 1000);
      if (!payload.tenantId || typeof payload.exp !== "number" || payload.exp <= now) {
        throw new MercadoLivreOAuthStateError();
      }
      return payload.tenantId;
    } catch {
      throw new MercadoLivreOAuthStateError();
    }
  }

  async getOAuthConnectUrl(tenantId: string): Promise<string> {
    await this.tenantService.getById(tenantId);

    if (!this.isOAuthConfigured()) {
      throw new MercadoLivreOAuthNotConfiguredError();
    }

    const state = this.signState(tenantId);
    const url = new URL("https://auth.mercadolivre.com.br/authorization");
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", this.config.clientId!.trim());
    url.searchParams.set("redirect_uri", this.config.redirectUri!.trim());
    url.searchParams.set("state", state);

    return url.toString();
  }

  async handleOAuthCallback(
    code: string,
    state: string
  ): Promise<{ tenantId: string; redirectUrl: string }> {
    const tenantId = this.verifyState(state);
    await this.tenantService.getById(tenantId);

    const tokens = await this.client.exchangeCode(code);
    const user = await this.client.getCurrentUser(tokens.accessToken);
    const expiresAt = new Date(Date.now() + tokens.expiresInSeconds * 1000);

    await this.repository.saveTokens(tenantId, {
      sellerId: user.id || tokens.userId,
      sellerNickname: user.nickname,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenExpiresAt: expiresAt
    });

    return {
      tenantId,
      redirectUrl: `${this.adminFrontendUrl}/admin/tenants/${encodeURIComponent(tenantId)}?mercadolivre=connected`
    };
  }

  async ensureValidAccessToken(
    record: TenantMercadoLivreIntegration
  ): Promise<string> {
    if (
      record.accessToken &&
      record.tokenExpiresAt &&
      record.tokenExpiresAt.getTime() > Date.now() + TOKEN_REFRESH_MARGIN_MS
    ) {
      return record.accessToken;
    }

    if (!record.refreshToken) {
      throw new Error("Mercado Livre refresh token is missing");
    }

    const refreshed = await this.client.refreshAccessToken(record.refreshToken);
    const expiresAt = new Date(Date.now() + refreshed.expiresInSeconds * 1000);

    await this.repository.saveTokens(record.tenantId, {
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken,
      tokenExpiresAt: expiresAt
    });

    return refreshed.accessToken;
  }

  async handleNotification(payload: {
    user_id?: number | string | undefined;
    topic?: string | undefined;
    resource?: string | undefined;
  }): Promise<{ processed: boolean; reason?: string }> {
    const sellerId =
      payload.user_id !== undefined ? String(payload.user_id).trim() : "";
    if (!sellerId || !payload.topic || !payload.resource) {
      return { processed: false, reason: "invalid_payload" };
    }

    const record = await this.repository.findActiveBySellerId(sellerId);
    if (!record) {
      return { processed: false, reason: "integration_not_found" };
    }

    const tenant = await this.tenantService.resolveById(record.tenantId);
    const agent = await this.agentService.resolveActiveAgentForTenant(tenant.id);
    const accessToken = await this.ensureValidAccessToken(record);

    if (payload.topic === "questions") {
      if (!record.autoReplyQuestions) {
        return { processed: false, reason: "auto_reply_questions_disabled" };
      }

      const questionId = payload.resource.split("/").filter(Boolean).pop() ?? "";
      if (!questionId) {
        return { processed: false, reason: "missing_question_id" };
      }

      const question = await this.client.getQuestion(accessToken, questionId);
      if (question.status !== "UNANSWERED") {
        return { processed: false, reason: "question_not_unanswered" };
      }

      const chunks = await this.knowledgeService.retrieveContextForMessage(
        tenant.id,
        question.text,
        4
      );

      const ragBlock =
        chunks.length > 0
          ? `\n\nBase de Conhecimento da Empresa:\n${chunks
              .map((c) => `[${c.documentTitle}]\n${c.content}`)
              .join("\n\n")}`
          : "";

      const instructions = [
        agent.instructions,
        ragBlock,
        "Regras obrigatórias do Mercado Livre: responda de forma objetiva em texto simples. É estritamente proibido incluir URLs, links, domínios, telefones, WhatsApp, Instagram, arrobas ou e-mails na resposta."
      ]
        .filter(Boolean)
        .join("\n\n");

      const aiResponse = await this.aiService.generate({
        model: agent.model,
        instructions,
        items: [{ role: "user", content: question.text }]
      });

      const safeReply = sanitizePublicQuestionReply(aiResponse.outputText);
      if (safeReply.length > 0) {
        await this.client.answerQuestion(accessToken, question.id, safeReply);
      }

      return { processed: true };
    }

    if (payload.topic === "messages") {
      if (!record.autoReplyMessages || !this.client.getPackMessage || !this.client.sendPackMessage) {
        return { processed: false, reason: "auto_reply_messages_disabled" };
      }

      const inbound = await this.client.getPackMessage(accessToken, payload.resource);
      if (!inbound || inbound.senderId === sellerId) {
        return { processed: false, reason: "ignored_message" };
      }

      const conversation =
        await this.conversationService.findOrCreateOpenConversationForChannel({
          tenantId: tenant.id,
          agentId: agent.id,
          channel: "mercadolivre",
          visitorId: inbound.packId
        });

      const turn = await this.agentEngineService.runTurn({
        tenantId: tenant.id,
        conversationId: conversation.id,
        userMessage: inbound.text
      });

      if (!turn.aiPaused && turn.assistantMessage) {
        await this.client.sendPackMessage(
          accessToken,
          inbound.packId,
          sellerId,
          turn.assistantMessage.content
        );
      }

      return { processed: true };
    }

    return { processed: false, reason: "unsupported_topic" };
  }
}
