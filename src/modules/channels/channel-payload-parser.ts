import type {
  ChannelProvider,
  ChannelType,
  NormalizedInboundMessage
} from "./channel.types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseMetaWhatsApp(payload: unknown): NormalizedInboundMessage[] {
  if (!isRecord(payload) || !Array.isArray(payload.entry)) {
    return [];
  }

  const messages: NormalizedInboundMessage[] = [];
  for (const entry of payload.entry) {
    if (!isRecord(entry) || !Array.isArray(entry.changes)) {
      continue;
    }

    for (const change of entry.changes) {
      if (!isRecord(change) || !isRecord(change.value)) {
        continue;
      }

      const rawMessages = change.value.messages;
      if (!Array.isArray(rawMessages)) {
        continue;
      }

      for (const msg of rawMessages) {
        if (!isRecord(msg) || msg.type !== "text") {
          continue;
        }
        const from = typeof msg.from === "string" ? msg.from.trim() : "";
        const body =
          isRecord(msg.text) && typeof msg.text.body === "string"
            ? msg.text.body.trim()
            : "";

        if (from.length > 0 && body.length > 0) {
          messages.push({
            externalSenderId: from,
            text: body,
            ...(typeof msg.id === "string" ? { externalMessageId: msg.id } : {})
          });
        }
      }
    }
  }

  return messages;
}

function parseEvolutionWhatsApp(payload: unknown): NormalizedInboundMessage[] {
  if (!isRecord(payload) || payload.event !== "messages.upsert" || !isRecord(payload.data)) {
    return [];
  }

  const data = payload.data;
  const key = isRecord(data.key) ? data.key : null;
  if (!key || key.fromMe === true) {
    return [];
  }

  const remoteJid = typeof key.remoteJid === "string" ? key.remoteJid.trim() : "";
  const sender = remoteJid.split("@")[0]?.trim() ?? "";
  if (sender.length === 0) {
    return [];
  }

  const messageObj = isRecord(data.message) ? data.message : null;
  if (!messageObj) {
    return [];
  }

  let text = "";
  if (typeof messageObj.conversation === "string") {
    text = messageObj.conversation.trim();
  } else if (
    isRecord(messageObj.extendedTextMessage) &&
    typeof messageObj.extendedTextMessage.text === "string"
  ) {
    text = messageObj.extendedTextMessage.text.trim();
  }

  if (text.length === 0) {
    return [];
  }

  return [
    {
      externalSenderId: sender,
      text,
      ...(typeof key.id === "string" ? { externalMessageId: key.id } : {})
    }
  ];
}

function parseMetaInstagram(payload: unknown): NormalizedInboundMessage[] {
  if (!isRecord(payload) || !Array.isArray(payload.entry)) {
    return [];
  }

  const messages: NormalizedInboundMessage[] = [];
  for (const entry of payload.entry) {
    if (!isRecord(entry) || !Array.isArray(entry.messaging)) {
      continue;
    }

    for (const event of entry.messaging) {
      if (!isRecord(event)) {
        continue;
      }

      const senderId =
        isRecord(event.sender) && typeof event.sender.id === "string"
          ? event.sender.id.trim()
          : "";
      const message = isRecord(event.message) ? event.message : null;

      if (!senderId || !message || message.is_echo === true) {
        continue;
      }

      const text = typeof message.text === "string" ? message.text.trim() : "";
      if (text.length > 0) {
        messages.push({
          externalSenderId: senderId,
          text,
          ...(typeof message.mid === "string" ? { externalMessageId: message.mid } : {})
        });
      }
    }
  }

  return messages;
}

function parseTelegram(payload: unknown): NormalizedInboundMessage[] {
  if (!isRecord(payload) || !isRecord(payload.message)) {
    return [];
  }

  const msg = payload.message;
  if (isRecord(msg.from) && msg.from.is_bot === true) {
    return [];
  }

  const chat = isRecord(msg.chat) ? msg.chat : null;
  if (!chat || (typeof chat.id !== "number" && typeof chat.id !== "string")) {
    return [];
  }

  const text = typeof msg.text === "string" ? msg.text.trim() : "";
  if (text.length === 0) {
    return [];
  }

  const messageId =
    typeof msg.message_id === "number" || typeof msg.message_id === "string"
      ? String(msg.message_id)
      : undefined;

  return [
    {
      externalSenderId: String(chat.id),
      text,
      ...(messageId !== undefined ? { externalMessageId: messageId } : {})
    }
  ];
}

export function parseInboundChannelPayload(
  channel: ChannelType,
  provider: ChannelProvider,
  payload: unknown
): NormalizedInboundMessage[] {
  switch (channel) {
    case "whatsapp":
      return provider === "evolution"
        ? parseEvolutionWhatsApp(payload)
        : parseMetaWhatsApp(payload);
    case "instagram":
      return parseMetaInstagram(payload);
    case "telegram":
      return parseTelegram(payload);
  }
}
