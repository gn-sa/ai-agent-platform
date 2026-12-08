import type { TenantWhatsAppConfig } from "../tenants/tenant.types.js";

export interface WhatsAppAudioRef {
  mediaId?: string;
  base64?: string;
  mimeType?: string;
  messagePayload?: Record<string, unknown>;
}

export interface NormalizedInboundMessage {
  externalMessageId: string;
  senderPhone: string;
  fromMe: boolean;
  inputType: "text" | "audio";
  text?: string;
  audioRef?: WhatsAppAudioRef;
  timestamp: number;
}

export interface DownloadedAudioMedia {
  buffer: Buffer;
  mimeType: string;
}

export interface WhatsAppProviderAdapter {
  parseInboundWebhook(
    payload: unknown,
    headers: Record<string, string | string[] | undefined>,
    config?: TenantWhatsAppConfig
  ): NormalizedInboundMessage[];

  downloadAudioMedia(
    mediaRef: WhatsAppAudioRef,
    config: TenantWhatsAppConfig
  ): Promise<DownloadedAudioMedia>;

  sendTextMessage(
    toPhone: string,
    text: string,
    config: TenantWhatsAppConfig
  ): Promise<void>;
}

export function normalizeWhatsAppPhone(raw: string): string {
  const withoutJid = raw.split("@")[0] ?? raw;
  return withoutJid.replace(/\D+/g, "");
}

export function normalizeAudioMimeType(mimeType?: string): string {
  if (!mimeType || mimeType.trim().length === 0) {
    return "audio/ogg";
  }

  const base = mimeType.split(";")[0]?.trim().toLowerCase() ?? "audio/ogg";
  if (base === "audio/opus") {
    return "audio/ogg";
  }
  return base;
}
