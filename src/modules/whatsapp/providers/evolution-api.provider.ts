import type { TenantWhatsAppConfig } from "../../tenants/tenant.types.js";
import {
  normalizeAudioMimeType,
  normalizeWhatsAppPhone,
  type DownloadedAudioMedia,
  type NormalizedInboundMessage,
  type WhatsAppAudioRef,
  type WhatsAppProviderAdapter
} from "../whatsapp.types.js";
import type { FetchLike } from "./meta-cloud.provider.js";

interface EvolutionMessageItem {
  key?: {
    id?: string;
    remoteJid?: string;
    fromMe?: boolean;
  };
  messageTimestamp?: number | string;
  base64?: string;
  message?: {
    conversation?: string;
    extendedTextMessage?: { text?: string };
    audioMessage?: {
      mimetype?: string;
      url?: string;
    };
    base64?: string;
  };
}

function stripBase64Prefix(raw: string): string {
  const commaIdx = raw.indexOf(",");
  if (raw.startsWith("data:") && commaIdx !== -1) {
    return raw.slice(commaIdx + 1);
  }
  return raw;
}

export class EvolutionApiProvider implements WhatsAppProviderAdapter {
  constructor(private readonly fetchFn: FetchLike = globalThis.fetch) {}

  parseInboundWebhook(
    payload: unknown,
    _headers: Record<string, string | string[] | undefined>,
    config?: TenantWhatsAppConfig
  ): NormalizedInboundMessage[] {
    if (!payload || typeof payload !== "object") {
      return [];
    }

    const root = payload as {
      event?: string;
      data?: EvolutionMessageItem | EvolutionMessageItem[];
    };

    const eventNormalized = (root.event ?? "").trim().toLowerCase().replace("_", ".");
    if (eventNormalized && eventNormalized !== "messages.upsert") {
      return [];
    }

    const items = Array.isArray(root.data)
      ? root.data
      : root.data
        ? [root.data]
        : [];

    const normalized: NormalizedInboundMessage[] = [];

    for (const item of items) {
      const key = item.key;
      const remoteJid = key?.remoteJid ?? "";
      const isGroup = remoteJid.endsWith("@g.us");
      if (
        !key?.id ||
        !remoteJid ||
        (isGroup && config?.ignoreGroups !== false) ||
        remoteJid === "status@broadcast"
      ) {
        continue;
      }

      const senderPhone = normalizeWhatsAppPhone(remoteJid);
      if (!senderPhone) {
        continue;
      }

      const fromMe = Boolean(key.fromMe);
      const tsNum =
        typeof item.messageTimestamp === "string"
          ? Number(item.messageTimestamp)
          : item.messageTimestamp;
      const timestamp =
        typeof tsNum === "number" && Number.isFinite(tsNum)
          ? tsNum > 1e12
            ? tsNum
            : tsNum * 1000
          : Date.now();

      const msg = item.message;
      if (!msg) {
        continue;
      }

      const textBody =
        typeof msg.conversation === "string"
          ? msg.conversation
          : typeof msg.extendedTextMessage?.text === "string"
            ? msg.extendedTextMessage.text
            : undefined;

      if (textBody !== undefined) {
        normalized.push({
          externalMessageId: key.id,
          senderPhone,
          remoteJid,
          ...(isGroup ? { isGroup: true } : {}),
          fromMe,
          inputType: "text",
          text: textBody,
          timestamp
        });
        continue;
      }

      if (msg.audioMessage) {
        const inlineBase64 = item.base64 ?? msg.base64;
        normalized.push({
          externalMessageId: key.id,
          senderPhone,
          remoteJid,
          ...(isGroup ? { isGroup: true } : {}),
          fromMe,
          inputType: "audio",
          audioRef: {
            mediaId: key.id,
            ...(inlineBase64 ? { base64: inlineBase64 } : {}),
            mimeType: normalizeAudioMimeType(msg.audioMessage.mimetype),
            messagePayload: item as unknown as Record<string, unknown>
          },
          timestamp
        });
      }
    }

    return normalized;
  }

  async downloadAudioMedia(
    mediaRef: WhatsAppAudioRef,
    config: TenantWhatsAppConfig
  ): Promise<DownloadedAudioMedia> {
    if (mediaRef.base64 && mediaRef.base64.trim().length > 0) {
      const clean = stripBase64Prefix(mediaRef.base64.trim());
      return {
        buffer: Buffer.from(clean, "base64"),
        mimeType: normalizeAudioMimeType(mediaRef.mimeType)
      };
    }

    if (
      !config.evolutionBaseUrl ||
      !config.evolutionApiKey ||
      !config.evolutionInstanceName
    ) {
      throw new Error("Evolution API credentials are not configured");
    }

    const baseUrl = config.evolutionBaseUrl.replace(/\/+$/, "");
    const response = await this.fetchFn(
      `${baseUrl}/chat/getBase64FromMediaMessage/${encodeURIComponent(config.evolutionInstanceName)}`,
      {
        method: "POST",
        headers: {
          apikey: config.evolutionApiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          message: mediaRef.messagePayload ?? { key: { id: mediaRef.mediaId } },
          convertToMp4: false
        })
      }
    );

    if (!response.ok) {
      throw new Error(
        `Evolution media download failed with status ${response.status}`
      );
    }

    const data = (await response.json()) as { base64?: string; mimetype?: string };
    if (!data.base64) {
      throw new Error("Evolution media response missing base64 payload");
    }

    return {
      buffer: Buffer.from(stripBase64Prefix(data.base64), "base64"),
      mimeType: normalizeAudioMimeType(data.mimetype ?? mediaRef.mimeType)
    };
  }

  async sendTextMessage(
    toPhone: string,
    text: string,
    config: TenantWhatsAppConfig
  ): Promise<void> {
    if (
      !config.evolutionBaseUrl ||
      !config.evolutionApiKey ||
      !config.evolutionInstanceName
    ) {
      throw new Error("Evolution API credentials are not configured");
    }

    const baseUrl = config.evolutionBaseUrl.replace(/\/+$/, "");
    const response = await this.fetchFn(
      `${baseUrl}/message/sendText/${encodeURIComponent(config.evolutionInstanceName)}`,
      {
        method: "POST",
        headers: {
          apikey: config.evolutionApiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          number: normalizeWhatsAppPhone(toPhone),
          text
        })
      }
    );

    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      throw new Error(
        `Evolution sendTextMessage failed (${response.status}): ${bodyText}`
      );
    }
  }
}
