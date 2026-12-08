import type { AgentService } from "../agents/agent.service.js";
import type { AgentEngineService } from "../ai/agent-engine.service.js";
import type { ConversationService } from "../conversations/conversation.service.js";
import type { TenantService } from "../tenants/tenant.service.js";
import type { Tenant, TenantWhatsAppConfig } from "../tenants/tenant.types.js";
import { AudioTranscriptionService } from "./audio-transcription.service.js";
import { EvolutionApiProvider } from "./providers/evolution-api.provider.js";
import { MetaCloudProvider } from "./providers/meta-cloud.provider.js";
import {
  isPhoneIgnored,
  type NormalizedInboundMessage,
  type WhatsAppProviderAdapter
} from "./whatsapp.types.js";

const AUDIO_FAILURE_FALLBACK_MESSAGE =
  "Não consegui entender ou processar o seu áudio. Por favor, escreva sua mensagem por texto ou envie um áudio mais curto.";

const DEFAULT_BUBBLE_DELAY_MS = 700;
const MAX_WHATSAPP_BUBBLES = 3;

export function splitMessageBubbles(
  text: string,
  maxBubbles = MAX_WHATSAPP_BUBBLES
): string[] {
  const blocks = text
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  if (blocks.length <= maxBubbles) {
    return blocks;
  }

  return [
    ...blocks.slice(0, maxBubbles - 1),
    blocks.slice(maxBubbles - 1).join("\n\n")
  ];
}

interface DebounceBucket {
  timer: ReturnType<typeof setTimeout>;
  texts: string[];
  tenantId: string;
  conversationId: string;
  senderPhone: string;
  config: TenantWhatsAppConfig;
  provider: WhatsAppProviderAdapter;
}

export interface WhatsAppOrchestratorOptions {
  metaProvider?: WhatsAppProviderAdapter;
  evolutionProvider?: WhatsAppProviderAdapter;
  now?: () => Date;
  bubbleDelayMs?: number;
  logger?: {
    debug: (obj: Record<string, unknown>, msg?: string) => void;
  };
}

export class WhatsAppOrchestratorService {
  private readonly metaProvider: WhatsAppProviderAdapter;
  private readonly evolutionProvider: WhatsAppProviderAdapter;
  private readonly nowFn: () => Date;
  private readonly bubbleDelayMs: number;
  private readonly logger: WhatsAppOrchestratorOptions["logger"];
  private readonly inFlightMessageIds = new Set<string>();
  private readonly debounceBuckets = new Map<string, DebounceBucket>();

  constructor(
    private readonly tenantService: TenantService,
    private readonly agentService: AgentService,
    private readonly conversationService: ConversationService,
    private readonly agentEngineService: AgentEngineService,
    private readonly audioTranscriptionService: AudioTranscriptionService,
    options: WhatsAppOrchestratorOptions = {}
  ) {
    this.metaProvider = options.metaProvider ?? new MetaCloudProvider();
    this.evolutionProvider = options.evolutionProvider ?? new EvolutionApiProvider();
    this.nowFn = options.now ?? (() => new Date());
    this.bubbleDelayMs = options.bubbleDelayMs ?? DEFAULT_BUBBLE_DELAY_MS;
    this.logger = options.logger;
  }

  getProvider(type: "META_CLOUD" | "EVOLUTION"): WhatsAppProviderAdapter {
    return type === "META_CLOUD" ? this.metaProvider : this.evolutionProvider;
  }

  async resolveTenantForMetaVerify(verifyToken: string): Promise<boolean> {
    const tenants = await this.tenantService.listTenants();
    return tenants.some(
      (tenant) =>
        tenant.status === "active" &&
        tenant.whatsappConfig?.provider === "META_CLOUD" &&
        Boolean(tenant.whatsappConfig.metaVerifyToken) &&
        tenant.whatsappConfig.metaVerifyToken === verifyToken
    );
  }

  async validateWebhookTenant(
    providerType: "META_CLOUD" | "EVOLUTION",
    tenantSlug: string
  ): Promise<{
    tenant: Tenant;
    config: TenantWhatsAppConfig;
    provider: WhatsAppProviderAdapter;
  } | null> {
    const tenant = await this.tenantService.resolveBySlug(tenantSlug);
    const config = tenant.whatsappConfig;

    if (!config || config.provider !== providerType) {
      return null;
    }

    return {
      tenant,
      config,
      provider: this.getProvider(providerType)
    };
  }

  async handleInboundWebhook(
    providerType: "META_CLOUD" | "EVOLUTION",
    tenantSlug: string,
    payload: unknown,
    headers: Record<string, string | string[] | undefined>
  ): Promise<void> {
    const resolved = await this.validateWebhookTenant(providerType, tenantSlug);
    if (!resolved) {
      return;
    }

    const { tenant, config, provider } = resolved;
    const messages = provider
      .parseInboundWebhook(payload, headers, config)
      .sort((a, b) => a.timestamp - b.timestamp);

    for (const msg of messages) {
      await this.processInboundMessage(tenant, config, provider, msg);
    }
  }

  private async processInboundMessage(
    tenant: Tenant,
    config: TenantWhatsAppConfig,
    provider: WhatsAppProviderAdapter,
    msg: NormalizedInboundMessage
  ): Promise<void> {
    const isGroupMessage =
      Boolean(msg.isGroup) ||
      Boolean(msg.remoteJid?.endsWith("@g.us")) ||
      msg.senderPhone.includes("@g.us");
    if (config.ignoreGroups !== false && isGroupMessage) {
      this.logger?.debug(
        {
          tenantId: tenant.id,
          externalMessageId: msg.externalMessageId,
          remoteJid: msg.remoteJid
        },
        "Ignoring WhatsApp group message"
      );
      return;
    }

    if (isPhoneIgnored(msg.senderPhone, config.ignoredPhones)) {
      this.logger?.debug(
        {
          tenantId: tenant.id,
          externalMessageId: msg.externalMessageId,
          senderPhone: msg.senderPhone
        },
        "Ignoring WhatsApp message from ignored phone"
      );
      return;
    }

    const dedupKey = `${tenant.id}:${msg.externalMessageId}`;
    if (this.inFlightMessageIds.has(dedupKey)) {
      return;
    }
    this.inFlightMessageIds.add(dedupKey);

    try {
      const existingMessage = await this.conversationService.findMessageByExternalId(
        tenant.id,
        msg.externalMessageId
      );
      if (existingMessage) {
        return;
      }

      const agent = await this.agentService.resolveActiveAgentForTenant(tenant.id);
      const conversation =
        await this.conversationService.findOrCreateOpenConversationForExternalContact({
          tenantId: tenant.id,
          agentId: agent.id,
          channel: "whatsapp",
          externalContactId: msg.senderPhone
        });

      if (msg.fromMe) {
        await this.handleHumanTakeover(tenant.id, conversation.id, config, msg);
        return;
      }

      let resolvedText = "";
      if (msg.inputType === "audio") {
        try {
          if (!msg.audioRef) {
            throw new Error("Missing audio reference");
          }
          const downloaded = await provider.downloadAudioMedia(msg.audioRef, config);
          resolvedText = await this.audioTranscriptionService.transcribe(
            downloaded.buffer,
            downloaded.mimeType
          );
        } catch {
          await provider.sendTextMessage(
            msg.senderPhone,
            AUDIO_FAILURE_FALLBACK_MESSAGE,
            config
          );
          return;
        }
      } else {
        resolvedText = msg.text?.trim() ?? "";
        if (!resolvedText) {
          return;
        }
      }

      await this.conversationService.addMessage({
        tenantId: tenant.id,
        conversationId: conversation.id,
        role: "user",
        content: resolvedText,
        inputType: msg.inputType,
        externalMessageId: msg.externalMessageId
      });

      const now = this.nowFn();
      const isHumanPaused =
        conversation.aiPaused ||
        Boolean(conversation.humanPausedUntil && now < conversation.humanPausedUntil);

      if (isHumanPaused) {
        return;
      }

      this.enqueueDebouncedTurn({
        tenantId: tenant.id,
        conversationId: conversation.id,
        senderPhone: msg.senderPhone,
        text: resolvedText,
        config,
        provider
      });
    } finally {
      this.inFlightMessageIds.delete(dedupKey);
    }
  }

  private async handleHumanTakeover(
    tenantId: string,
    conversationId: string,
    config: TenantWhatsAppConfig,
    msg: NormalizedInboundMessage
  ): Promise<void> {
    const takeoverMinutes = config.humanTakeoverMinutes ?? 45;
    const pausedUntil = new Date(
      this.nowFn().getTime() + takeoverMinutes * 60_000
    );

    await this.conversationService.setHumanPausedUntil(
      tenantId,
      conversationId,
      pausedUntil
    );

    const bucketKey = `${tenantId}:${msg.senderPhone}`;
    const pendingBucket = this.debounceBuckets.get(bucketKey);
    if (pendingBucket) {
      clearTimeout(pendingBucket.timer);
      this.debounceBuckets.delete(bucketKey);
    }

    if (msg.text && msg.text.trim().length > 0) {
      await this.conversationService.addMessage({
        tenantId,
        conversationId,
        role: "assistant",
        content: msg.text.trim(),
        inputType: "text",
        externalMessageId: msg.externalMessageId
      });
    }
  }

  private enqueueDebouncedTurn(params: {
    tenantId: string;
    conversationId: string;
    senderPhone: string;
    text: string;
    config: TenantWhatsAppConfig;
    provider: WhatsAppProviderAdapter;
  }): void {
    const bucketKey = `${params.tenantId}:${params.senderPhone}`;
    const debounceMs = params.config.debounceMs ?? 4000;
    const existing = this.debounceBuckets.get(bucketKey);

    const texts = existing ? [...existing.texts, params.text] : [params.text];
    if (existing) {
      clearTimeout(existing.timer);
    }

    const timer = setTimeout(() => {
      void this.flushDebounceBucket(bucketKey).catch(() => {
        // Prevent unhandled rejection in background timer.
      });
    }, debounceMs);

    this.debounceBuckets.set(bucketKey, {
      timer,
      texts,
      tenantId: params.tenantId,
      conversationId: params.conversationId,
      senderPhone: params.senderPhone,
      config: params.config,
      provider: params.provider
    });
  }

  async flushDebounceBucket(bucketKey: string): Promise<void> {
    const bucket = this.debounceBuckets.get(bucketKey);
    if (!bucket) {
      return;
    }
    this.debounceBuckets.delete(bucketKey);

    const conversation = await this.conversationService.getConversationById(
      bucket.tenantId,
      bucket.conversationId
    );
    const now = this.nowFn();
    if (
      conversation.aiPaused ||
      (conversation.humanPausedUntil && now < conversation.humanPausedUntil)
    ) {
      return;
    }

    const combinedText = bucket.texts.join("\n");
    const result = await this.agentEngineService.runTurn({
      tenantId: bucket.tenantId,
      conversationId: bucket.conversationId,
      userMessage: combinedText,
      skipPersistUserMessage: true
    });

    if (result.assistantMessage?.content) {
      const bubbles = splitMessageBubbles(result.assistantMessage.content);
      for (let i = 0; i < bubbles.length; i += 1) {
        if (i > 0 && this.bubbleDelayMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, this.bubbleDelayMs));
        }
        await bucket.provider.sendTextMessage(
          bucket.senderPhone,
          bubbles[i]!,
          bucket.config
        );
      }
    }
  }

  clearPendingTimers(): void {
    for (const bucket of this.debounceBuckets.values()) {
      clearTimeout(bucket.timer);
    }
    this.debounceBuckets.clear();
  }
}
