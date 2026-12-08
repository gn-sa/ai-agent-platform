import { createHmac, timingSafeEqual } from "node:crypto";
import type { TenantWhatsAppConfig } from "../../tenants/tenant.types.js";
import {
  normalizeAudioMimeType,
  normalizeWhatsAppPhone,
  type DownloadedAudioMedia,
  type NormalizedInboundMessage,
  type WhatsAppAudioRef,
  type WhatsAppProviderAdapter
} from "../whatsapp.types.js";

const META_GRAPH_API_BASE = "https://graph.facebook.com/v21.0";

export type FetchLike = typeof fetch;

export function verifyMetaSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  appSecret: string
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }

  const providedHex = signatureHeader.slice("sha256=".length).trim();
  const expectedHex = createHmac("sha256", appSecret).update(rawBody).digest("hex");

  const providedBuf = Buffer.from(providedHex, "utf8");
  const expectedBuf = Buffer.from(expectedHex, "utf8");

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(providedBuf, expectedBuf);
}

export class MetaCloudProvider implements WhatsAppProviderAdapter {
  constructor(private readonly fetchFn: FetchLike = globalThis.fetch) {}

  parseInboundWebhook(
    payload: unknown,
    headers: Record<string, string | string[] | undefined>,
    config?: TenantWhatsAppConfig
  ): NormalizedInboundMessage[] {
    if (config?.metaAppSecret) {
      const sigHeader = Array.isArray(headers["x-hub-signature-256"])
        ? headers["x-hub-signature-256"][0]
        : headers["x-hub-signature-256"];
      const rawBodyHeader = (headers as Record<string, unknown>)["__rawBody"];
      if (sigHeader && typeof rawBodyHeader === "string") {
        if (!verifyMetaSignature(rawBodyHeader, sigHeader, config.metaAppSecret)) {
          throw new Error("Invalid Meta webhook signature");
        }
      }
    }

    if (!payload || typeof payload !== "object") {
      return [];
    }

    const root = payload as {
      entry?: Array<{
        changes?: Array<{
          value?: {
            messages?: Array<{
              id?: string;
              from?: string;
              timestamp?: string;
              type?: string;
              text?: { body?: string };
              audio?: { id?: string; mime_type?: string };
            }>;
          };
        }>;
      }>;
    };

    const normalized: NormalizedInboundMessage[] = [];

    for (const entry of root.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const messages = change.value?.messages ?? [];
        for (const msg of messages) {
          if (!msg.id || !msg.from) {
            continue;
          }

          const senderPhone = normalizeWhatsAppPhone(msg.from);
          if (!senderPhone) {
            continue;
          }

          const tsSeconds = msg.timestamp ? Number(msg.timestamp) : NaN;
          const timestamp = Number.isFinite(tsSeconds) ? tsSeconds * 1000 : Date.now();

          if (msg.type === "text" && typeof msg.text?.body === "string") {
            normalized.push({
              externalMessageId: msg.id,
              senderPhone,
              fromMe: false,
              inputType: "text",
              text: msg.text.body,
              timestamp
            });
          } else if (msg.type === "audio" && typeof msg.audio?.id === "string") {
            normalized.push({
              externalMessageId: msg.id,
              senderPhone,
              fromMe: false,
              inputType: "audio",
              audioRef: {
                mediaId: msg.audio.id,
                mimeType: normalizeAudioMimeType(msg.audio.mime_type)
              },
              timestamp
            });
          }
        }
      }
    }

    return normalized;
  }

  async downloadAudioMedia(
    mediaRef: WhatsAppAudioRef,
    config: TenantWhatsAppConfig
  ): Promise<DownloadedAudioMedia> {
    if (!config.metaAccessToken) {
      throw new Error("Meta access token is not configured");
    }
    if (!mediaRef.mediaId) {
      throw new Error("Meta mediaId is required to download audio");
    }

    const metaRes = await this.fetchFn(
      `${META_GRAPH_API_BASE}/${encodeURIComponent(mediaRef.mediaId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.metaAccessToken}`
        }
      }
    );

    if (!metaRes.ok) {
      throw new Error(`Meta media metadata request failed with status ${metaRes.status}`);
    }

    const mediaInfo = (await metaRes.json()) as { url?: string; mime_type?: string };
    if (!mediaInfo.url) {
      throw new Error("Meta media metadata response missing download url");
    }

    const fileRes = await this.fetchFn(mediaInfo.url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${config.metaAccessToken}`
      }
    });

    if (!fileRes.ok) {
      throw new Error(`Meta media binary download failed with status ${fileRes.status}`);
    }

    const arrayBuffer = await fileRes.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType: normalizeAudioMimeType(mediaInfo.mime_type ?? mediaRef.mimeType)
    };
  }

  async sendTextMessage(
    toPhone: string,
    text: string,
    config: TenantWhatsAppConfig
  ): Promise<void> {
    if (!config.metaPhoneNumberId || !config.metaAccessToken) {
      throw new Error("Meta Cloud API credentials are not configured");
    }

    const response = await this.fetchFn(
      `${META_GRAPH_API_BASE}/${encodeURIComponent(config.metaPhoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.metaAccessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: normalizeWhatsAppPhone(toPhone),
          type: "text",
          text: {
            preview_url: false,
            body: text
          }
        })
      }
    );

    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      throw new Error(
        `Meta Cloud sendTextMessage failed (${response.status}): ${bodyText}`
      );
    }
  }
}
