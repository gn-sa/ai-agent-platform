import { createHash, timingSafeEqual } from "node:crypto";
import type { AgentService } from "../agents/agent.service.js";
import type { AgentEngineService } from "../ai/agent-engine.service.js";
import type { ConversationService } from "../conversations/conversation.service.js";
import type { TenantService } from "../tenants/tenant.service.js";
import { parseInboundChannelPayload } from "./channel-payload-parser.js";
import { WebhookForbiddenError } from "./channel.errors.js";
import type {
  ChannelConnection,
  ChannelConnectionRepository,
  ChannelOutboundDispatcher,
  ChannelProvider,
  ChannelType,
  PublicChannelConnection,
  UpsertChannelConnectionInput
} from "./channel.types.js";

function safeTokenEquals(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a).digest();
  const digestB = createHash("sha256").update(b).digest();
  return timingSafeEqual(digestA, digestB);
}

export function toPublicChannelConnection(
  connection: ChannelConnection
): PublicChannelConnection {
  return {
    id: connection.id,
    tenantId: connection.tenantId,
    channel: connection.channel,
    provider: connection.provider,
    status: connection.status,
    verifyToken: connection.verifyToken,
    hasAccessToken: Boolean(
      connection.accessToken && connection.accessToken.trim().length > 0
    ),
    externalAccountId: connection.externalAccountId,
    apiBaseUrl: connection.apiBaseUrl,
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt
  };
}

export class ChannelService {
  constructor(
    private readonly channelRepository: ChannelConnectionRepository,
    private readonly tenantService: TenantService,
    private readonly agentService: AgentService,
    private readonly conversationService: ConversationService,
    private readonly agentEngineService: AgentEngineService,
    private readonly outboundDispatcher: ChannelOutboundDispatcher
  ) {}

  async listTenantChannels(tenantId: string): Promise<PublicChannelConnection[]> {
    await this.tenantService.getById(tenantId);
    const connections = await this.channelRepository.listByTenant(tenantId);
    return connections.map(toPublicChannelConnection);
  }

  async upsertTenantChannel(
    tenantId: string,
    channel: ChannelType,
    input: UpsertChannelConnectionInput
  ): Promise<PublicChannelConnection> {
    await this.tenantService.getById(tenantId);
    const saved = await this.channelRepository.upsert(tenantId, channel, input);
    return toPublicChannelConnection(saved);
  }

  async verifyWebhookChallenge(
    tenantSlug: string,
    channel: ChannelType,
    mode: string | undefined,
    verifyToken: string | undefined,
    challenge: string | undefined
  ): Promise<string> {
    const tenant = await this.tenantService.resolveBySlug(tenantSlug);
    const connection = await this.channelRepository.findByTenantAndChannel(
      tenant.id,
      channel
    );

    if (
      !connection ||
      connection.status !== "active" ||
      mode !== "subscribe" ||
      !connection.verifyToken ||
      !verifyToken ||
      !challenge ||
      !safeTokenEquals(verifyToken, connection.verifyToken)
    ) {
      throw new WebhookForbiddenError("Invalid webhook verification");
    }

    return challenge;
  }

  async handleInboundWebhook(
    tenantSlug: string,
    channel: ChannelType,
    rawPayload: unknown,
    headers?: Record<string, string | string[] | undefined>
  ): Promise<{ processed: number }> {
    const tenant = await this.tenantService.resolveBySlug(tenantSlug);
    const connection = await this.channelRepository.findByTenantAndChannel(
      tenant.id,
      channel
    );

    if (!connection || connection.status !== "active") {
      throw new WebhookForbiddenError("Channel is not active for this tenant");
    }

    if (channel === "telegram" && connection.verifyToken) {
      const rawSecret = headers?.["x-telegram-bot-api-secret-token"];
      const providedSecret =
        typeof rawSecret === "string" ? rawSecret.trim() : "";
      if (
        providedSecret.length === 0 ||
        !safeTokenEquals(providedSecret, connection.verifyToken)
      ) {
        throw new WebhookForbiddenError("Invalid Telegram secret token");
      }
    }

    const inboundMessages = parseInboundChannelPayload(
      channel,
      connection.provider as ChannelProvider,
      rawPayload
    );

    if (inboundMessages.length === 0) {
      return { processed: 0 };
    }

    const agent = await this.agentService.resolveActiveAgentForTenant(tenant.id);

    for (const msg of inboundMessages) {
      const conversation =
        await this.conversationService.findOrCreateOpenConversationForChannel({
          tenantId: tenant.id,
          agentId: agent.id,
          channel,
          visitorId: msg.externalSenderId
        });

      const turn = await this.agentEngineService.runTurn({
        tenantId: tenant.id,
        conversationId: conversation.id,
        userMessage: msg.text
      });

      if (!turn.aiPaused && turn.assistantMessage) {
        await this.outboundDispatcher.sendText({
          connection,
          externalSenderId: msg.externalSenderId,
          text: turn.assistantMessage.content
        });
      }
    }

    return { processed: inboundMessages.length };
  }
}
