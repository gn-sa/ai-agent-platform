import { describe, expect, it, vi } from "vitest";
import { AgentService } from "../agents/agent.service.js";
import { InMemoryAgentRepository } from "../agents/in-memory-agent.repository.js";
import { AgentEngineService } from "../ai/agent-engine.service.js";
import { AIService } from "../ai/ai.service.js";
import type { AIProvider } from "../ai/ai.types.js";
import { ConversationService } from "../conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "../conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationRepository } from "../conversations/in-memory-conversation.repository.js";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import { ToolRegistry } from "../tools/tool.registry.js";
import { ToolService } from "../tools/tool.service.js";
import { parseInboundChannelPayload } from "./channel-payload-parser.js";
import { WebhookForbiddenError } from "./channel.errors.js";
import { ChannelService } from "./channel.service.js";
import type { ChannelOutboundDispatcher } from "./channel.types.js";
import { InMemoryChannelRepository } from "./in-memory-channel.repository.js";

function createTestSetup() {
  const tenantRepo = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepo);
  const agentRepo = new InMemoryAgentRepository();
  const agentService = new AgentService(agentRepo, tenantService);
  const convRepo = new InMemoryConversationRepository();
  const msgRepo = new InMemoryConversationMessageRepository();
  const conversationService = new ConversationService(
    convRepo,
    msgRepo,
    tenantService,
    agentService
  );
  const toolRegistry = new ToolRegistry();
  const toolService = new ToolService(toolRegistry, conversationService, agentService);

  const mockProvider: AIProvider = {
    name: "openai",
    isAvailable: () => true,
    generate: vi.fn().mockResolvedValue({
      provider: "openai",
      model: "gpt-4o-mini",
      outputText: "Resposta automática do agente.",
      toolCalls: []
    })
  };
  const aiService = new AIService([mockProvider]);
  const agentEngineService = new AgentEngineService(
    aiService,
    tenantService,
    agentService,
    conversationService,
    toolRegistry,
    toolService
  );

  const channelRepo = new InMemoryChannelRepository();
  const outboundDispatcher: ChannelOutboundDispatcher = {
    sendText: vi.fn().mockResolvedValue(undefined)
  };
  const channelService = new ChannelService(
    channelRepo,
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    outboundDispatcher
  );

  return {
    tenantService,
    agentService,
    conversationService,
    channelService,
    outboundDispatcher,
    mockProvider
  };
}

describe("Channels module", () => {
  it("should parse inbound payloads for Meta WhatsApp, Evolution WhatsApp, Instagram and Telegram while ignoring non-message events", () => {
    // Meta WhatsApp text
    expect(
      parseInboundChannelPayload("whatsapp", "meta", {
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [
                    { id: "wamid.1", from: "5511999990000", type: "text", text: { body: "Oi Meta" } }
                  ]
                }
              }
            ]
          }
        ]
      })
    ).toEqual([
      { externalSenderId: "5511999990000", text: "Oi Meta", externalMessageId: "wamid.1" }
    ]);

    // Meta WhatsApp status-only event -> []
    expect(
      parseInboundChannelPayload("whatsapp", "meta", {
        entry: [{ changes: [{ value: { statuses: [{ id: "wamid.1", status: "read" }] } }] }]
      })
    ).toEqual([]);

    // Evolution WhatsApp
    expect(
      parseInboundChannelPayload("whatsapp", "evolution", {
        event: "messages.upsert",
        data: {
          key: { id: "evo-1", fromMe: false, remoteJid: "5511888887777@s.whatsapp.net" },
          message: { conversation: "Oi Evolution" }
        }
      })
    ).toEqual([
      { externalSenderId: "5511888887777", text: "Oi Evolution", externalMessageId: "evo-1" }
    ]);

    // Evolution fromMe -> []
    expect(
      parseInboundChannelPayload("whatsapp", "evolution", {
        event: "messages.upsert",
        data: {
          key: { id: "evo-2", fromMe: true, remoteJid: "5511888887777@s.whatsapp.net" },
          message: { conversation: "Echo" }
        }
      })
    ).toEqual([]);

    // Instagram
    expect(
      parseInboundChannelPayload("instagram", "meta", {
        entry: [
          {
            messaging: [
              { sender: { id: "ig-user-1" }, message: { mid: "mid.1", text: "Oi Insta" } },
              { sender: { id: "ig-page" }, message: { mid: "mid.2", text: "Echo", is_echo: true } }
            ]
          }
        ]
      })
    ).toEqual([
      { externalSenderId: "ig-user-1", text: "Oi Insta", externalMessageId: "mid.1" }
    ]);

    // Telegram
    expect(
      parseInboundChannelPayload("telegram", "telegram", {
        message: {
          message_id: 42,
          from: { id: 123, is_bot: false },
          chat: { id: 987654 },
          text: "Oi Telegram"
        }
      })
    ).toEqual([
      { externalSenderId: "987654", text: "Oi Telegram", externalMessageId: "42" }
    ]);

    expect(
      parseInboundChannelPayload("telegram", "telegram", {
        message: {
          message_id: 43,
          from: { id: 123, is_bot: true },
          chat: { id: 987654 },
          text: "Bot message"
        }
      })
    ).toEqual([]);
  });

  it("should verify webhook challenge only when tenant, channel and verifyToken match", async () => {
    const { tenantService, channelService } = createTestSetup();
    const tenant = await tenantService.createTenant({
      name: "Clinica X",
      slug: "clinica-x"
    });

    await channelService.upsertTenantChannel(tenant.id, "whatsapp", {
      provider: "meta",
      status: "active",
      verifyToken: "my-verify-token"
    });

    await expect(
      channelService.verifyWebhookChallenge(
        "clinica-x",
        "whatsapp",
        "subscribe",
        "my-verify-token",
        "challenge-123"
      )
    ).resolves.toBe("challenge-123");

    await expect(
      channelService.verifyWebhookChallenge(
        "clinica-x",
        "whatsapp",
        "subscribe",
        "wrong-token",
        "challenge-123"
      )
    ).rejects.toThrow(WebhookForbiddenError);
  });

  it("should maintain conversation continuity per external sender, validate Telegram secret, and dispatch outbound reply", async () => {
    const {
      tenantService,
      agentService,
      conversationService,
      channelService,
      outboundDispatcher
    } = createTestSetup();

    const tenant = await tenantService.createTenant({
      name: "Loja Telegram",
      slug: "loja-telegram"
    });
    await agentService.createAgent({
      tenantId: tenant.id,
      name: "Bot",
      instructions: "Ajude.",
      model: "gpt-4o-mini"
    });
    await channelService.upsertTenantChannel(tenant.id, "telegram", {
      provider: "telegram",
      status: "active",
      verifyToken: "tg-secret-123",
      accessToken: "bot-token-abc"
    });

    // Secret inválido -> 403
    await expect(
      channelService.handleInboundWebhook(
        "loja-telegram",
        "telegram",
        {
          message: { message_id: 1, from: { is_bot: false }, chat: { id: 555 }, text: "Oi" }
        },
        { "x-telegram-bot-api-secret-token": "wrong" }
      )
    ).rejects.toThrow(WebhookForbiddenError);

    // Duas mensagens do mesmo remetente devem reutilizar a mesma conversa aberta
    await channelService.handleInboundWebhook(
      "loja-telegram",
      "telegram",
      {
        message: { message_id: 1, from: { is_bot: false }, chat: { id: 555 }, text: "Oi 1" }
      },
      { "x-telegram-bot-api-secret-token": "tg-secret-123" }
    );
    await channelService.handleInboundWebhook(
      "loja-telegram",
      "telegram",
      {
        message: { message_id: 2, from: { is_bot: false }, chat: { id: 555 }, text: "Oi 2" }
      },
      { "x-telegram-bot-api-secret-token": "tg-secret-123" }
    );

    const conversations = await conversationService.listConversationsByTenant(tenant.id);
    expect(conversations).toHaveLength(1);
    expect(conversations[0].channel).toBe("telegram");
    expect(conversations[0].visitorId).toBe("555");

    const messages = await conversationService.getMessages(tenant.id, conversations[0].id);
    expect(messages).toHaveLength(4);
    expect(outboundDispatcher.sendText).toHaveBeenCalledTimes(2);

    // Se a conversa for fechada, a próxima mensagem cria uma nova conversa aberta
    await conversationService.closeConversation(tenant.id, conversations[0].id);
    await channelService.handleInboundWebhook(
      "loja-telegram",
      "telegram",
      {
        message: { message_id: 3, from: { is_bot: false }, chat: { id: 555 }, text: "Oi 3" }
      },
      { "x-telegram-bot-api-secret-token": "tg-secret-123" }
    );

    const conversationsAfterClose = await conversationService.listConversationsByTenant(
      tenant.id
    );
    expect(conversationsAfterClose).toHaveLength(2);
  });
});
