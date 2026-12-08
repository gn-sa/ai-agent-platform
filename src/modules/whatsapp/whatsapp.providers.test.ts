import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { TenantWhatsAppConfig } from "../tenants/tenant.types.js";
import { EvolutionApiProvider } from "./providers/evolution-api.provider.js";
import { MetaCloudProvider, verifyMetaSignature } from "./providers/meta-cloud.provider.js";
import { expandBrazilianPhoneVariants, isPhoneIgnored } from "./whatsapp.types.js";

describe("MetaCloudProvider", () => {
  const metaConfig: TenantWhatsAppConfig = {
    provider: "META_CLOUD",
    metaPhoneNumberId: "100200300",
    metaAccessToken: "meta-token-123",
    metaVerifyToken: "verify-123",
    metaAppSecret: "app-secret-123"
  };

  it("normalizes inbound text and audio messages", () => {
    const provider = new MetaCloudProvider();
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: "wamid.text.1",
                    from: "5511999998888",
                    timestamp: "1700000000",
                    type: "text",
                    text: { body: "Olá, quero agendar" }
                  },
                  {
                    id: "wamid.audio.1",
                    from: "5511999998888",
                    timestamp: "1700000005",
                    type: "audio",
                    audio: { id: "media-abc", mime_type: "audio/ogg; codecs=opus" }
                  }
                ]
              }
            }
          ]
        }
      ]
    };

    const messages = provider.parseInboundWebhook(payload, {}, metaConfig);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({
      externalMessageId: "wamid.text.1",
      senderPhone: "5511999998888",
      fromMe: false,
      inputType: "text",
      text: "Olá, quero agendar",
      timestamp: 1700000000000
    });
    expect(messages[1]).toEqual({
      externalMessageId: "wamid.audio.1",
      senderPhone: "5511999998888",
      fromMe: false,
      inputType: "audio",
      audioRef: {
        mediaId: "media-abc",
        mimeType: "audio/ogg"
      },
      timestamp: 1700000005000
    });
  });

  it("verifies Meta HMAC SHA-256 signature", () => {
    const body = JSON.stringify({ hello: "world" });
    const sig =
      "sha256=" + createHmac("sha256", "app-secret-123").update(body).digest("hex");

    expect(verifyMetaSignature(body, sig, "app-secret-123")).toBe(true);
    expect(verifyMetaSignature(body, "sha256=invalid", "app-secret-123")).toBe(false);
  });

  it("downloads audio via Graph API two-step flow and sends text messages", async () => {
    const audioBytes = Uint8Array.from([1, 2, 3, 4]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          url: "https://lookaside.fbsbx.com/audio-file",
          mime_type: "audio/ogg"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => audioBytes.buffer
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => "{}"
      });

    const provider = new MetaCloudProvider(fetchMock as unknown as typeof fetch);

    const media = await provider.downloadAudioMedia(
      { mediaId: "media-abc", mimeType: "audio/ogg" },
      metaConfig
    );
    expect(media.mimeType).toBe("audio/ogg");
    expect(media.buffer).toEqual(Buffer.from(audioBytes));

    await provider.sendTextMessage("5511999998888", "Tudo certo!", metaConfig);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      "https://graph.facebook.com/v21.0/100200300/messages"
    );
  });
});

describe("EvolutionApiProvider", () => {
  const evolutionConfig: TenantWhatsAppConfig = {
    provider: "EVOLUTION",
    evolutionBaseUrl: "https://evo.example.com",
    evolutionApiKey: "evo-key-123",
    evolutionInstanceName: "clinica-01"
  };

  it("normalizes conversation, extendedTextMessage, audioMessage, and fromMe=true", () => {
    const provider = new EvolutionApiProvider();
    const payload = {
      event: "messages.upsert",
      data: [
        {
          key: {
            id: "evo-1",
            remoteJid: "5511988887777@s.whatsapp.net",
            fromMe: false
          },
          messageTimestamp: 1700000010,
          message: {
            conversation: "Oi"
          }
        },
        {
          key: {
            id: "evo-2",
            remoteJid: "5511988887777@s.whatsapp.net",
            fromMe: true
          },
          messageTimestamp: 1700000020,
          message: {
            extendedTextMessage: { text: "Olá, sou da recepção" }
          }
        },
        {
          key: {
            id: "evo-3",
            remoteJid: "5511988887777@s.whatsapp.net",
            fromMe: false
          },
          messageTimestamp: 1700000030,
          message: {
            audioMessage: { mimetype: "audio/ogg; codecs=opus" }
          }
        },
        {
          key: {
            id: "evo-group",
            remoteJid: "12036300000@g.us",
            fromMe: false
          },
          message: { conversation: "Ignorar grupo" }
        }
      ]
    };

    const messages = provider.parseInboundWebhook(payload, {}, evolutionConfig);
    expect(messages).toHaveLength(3);
    expect(messages[0]).toMatchObject({
      externalMessageId: "evo-1",
      senderPhone: "5511988887777",
      fromMe: false,
      inputType: "text",
      text: "Oi"
    });
    expect(messages[1]).toMatchObject({
      externalMessageId: "evo-2",
      senderPhone: "5511988887777",
      fromMe: true,
      inputType: "text",
      text: "Olá, sou da recepção"
    });
    expect(messages[2]).toMatchObject({
      externalMessageId: "evo-3",
      senderPhone: "5511988887777",
      fromMe: false,
      inputType: "audio",
      audioRef: {
        mediaId: "evo-3",
        mimeType: "audio/ogg"
      }
    });
  });

  it("downloads audio via Evolution API and sends text messages", async () => {
    const rawAudio = Buffer.from("ogg-binary-content");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          base64: rawAudio.toString("base64"),
          mimetype: "audio/ogg"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => "{}"
      });

    const provider = new EvolutionApiProvider(fetchMock as unknown as typeof fetch);
    const downloaded = await provider.downloadAudioMedia(
      { mediaId: "evo-3", mimeType: "audio/ogg" },
      evolutionConfig
    );
    expect(downloaded.buffer).toEqual(rawAudio);
    expect(downloaded.mimeType).toBe("audio/ogg");

    await provider.sendTextMessage("5511988887777", "Resposta!", evolutionConfig);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://evo.example.com/message/sendText/clinica-01"
    );
  });
});

describe("Brazilian phone variants and ignoredPhones matching", () => {
  it("expands 10/11-digit local phones to 55 + 12/13-digit variants", () => {
    expect(expandBrazilianPhoneVariants("11988887777")).toEqual([
      "5511988887777",
      "551188887777"
    ]);
    expect(expandBrazilianPhoneVariants("+55 (11) 8888-7777")).toEqual([
      "551188887777",
      "5511988887777"
    ]);
  });

  it("matches ignored phone with 9th digit against webhook without 9th digit and vice-versa", () => {
    expect(isPhoneIgnored("551188887777", ["5511988887777"])).toBe(true);
    expect(isPhoneIgnored("5511988887777", ["551188887777"])).toBe(true);
    expect(isPhoneIgnored("5511988887777", ["1188887777"])).toBe(true);
    expect(isPhoneIgnored("5511977776666", ["5511988887777"])).toBe(false);
    expect(isPhoneIgnored("5511988887777", [])).toBe(false);
  });
});
