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
  remoteJid?: string;
  isGroup?: boolean;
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

export function normalizeIgnoredPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D+/g, "");
  if (!digits) {
    return "";
  }
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

export function expandBrazilianPhoneVariants(rawPhone: string): string[] {
  const normalized = normalizeIgnoredPhone(rawPhone);
  if (!normalized) {
    return [];
  }

  if (normalized.startsWith("55") && normalized.length === 12) {
    const ddd = normalized.slice(2, 4);
    const local = normalized.slice(4);
    return [normalized, `55${ddd}9${local}`];
  }

  if (
    normalized.startsWith("55") &&
    normalized.length === 13 &&
    normalized[4] === "9"
  ) {
    const ddd = normalized.slice(2, 4);
    const local = normalized.slice(5);
    return [normalized, `55${ddd}${local}`];
  }

  return [normalized];
}

export function isPhoneIgnored(
  senderPhone: string,
  ignoredPhones?: string[]
): boolean {
  if (!ignoredPhones || ignoredPhones.length === 0) {
    return false;
  }

  const senderVariants = expandBrazilianPhoneVariants(senderPhone);
  if (senderVariants.length === 0) {
    return false;
  }

  const senderSet = new Set(senderVariants);
  for (const ignored of ignoredPhones) {
    const ignoredVariants = expandBrazilianPhoneVariants(ignored);
    if (ignoredVariants.some((variant) => senderSet.has(variant))) {
      return true;
    }
  }

  return false;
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
