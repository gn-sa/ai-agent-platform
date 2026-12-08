import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { AgentService } from "../agents/agent.service.js";
import { InMemoryAgentRepository } from "../agents/in-memory-agent.repository.js";
import { AgentEngineService } from "../ai/agent-engine.service.js";
import { AIService } from "../ai/ai.service.js";
import type { AIProvider } from "../ai/ai.types.js";
import { ConversationSessionService } from "../conversations/conversation-session.service.js";
import { InMemoryConversationLockManager } from "../conversations/conversation-lock.js";
import { ConversationService } from "../conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "../conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationSessionRepository } from "../conversations/in-memory-conversation-session.repository.js";
import { InMemoryConversationRepository } from "../conversations/in-memory-conversation.repository.js";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import { ToolRegistry } from "../tools/tool.registry.js";
import { ToolService } from "../tools/tool.service.js";
import { InMemoryIpRateLimiter } from "../../shared/http/rate-limit.js";
import {
  AudioTranscriptionService,
  MAX_AUDIO_BUFFER_BYTES
} from "./audio-transcription.service.js";
import { WhatsAppOrchestratorService } from "./whatsapp-orchestrator.service.js";
import type { WhatsAppProviderAdapter } from "./whatsapp.types.js";

function createTestContext(options?: {
  aiReply?: string;
  now?: () => Date;
  transcriptionText?: string;
  transcriptionError?: Error;
}) {
  const tenantService = new TenantService(new InMemoryTenantRepository());
  const toolRegistry = new ToolRegistry();
  const agentService = new AgentService(
    new InMemoryAgentRepository(),
    tenantService,
    toolRegistry
  );
  const conversationService = new ConversationService(
    new InMemoryConversationRepository(),
    new InMemoryConversationMessageRepository(),
    tenantService,
    agentService
  );
  const toolService = new ToolService(toolRegistry, conversationService, agentService);

  const generateMock = vi.fn(async () => ({
    provider: "gemini" as const,
    model: "gemini-2.5-flash",
    outputText: options?.aiReply ?? "Olá! Como posso ajudar?",
    toolCalls: []
  }));
  const mockProvider: AIProvider = {
    name: "gemini",
    isAvailable: () => true,
    supportsModel: () => true,
    generate: generateMock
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

  const runTurnSpy = vi.spyOn(agentEngineService, "runTurn");

  const audioTranscriptionService = new AudioTranscriptionService();
  const transcribeSpy = options?.transcriptionError
    ? vi
        .spyOn(audioTranscriptionService, "transcribe")
        .mockRejectedValue(options.transcriptionError)
    : vi
        .spyOn(audioTranscriptionService, "transcribe")
        .mockResolvedValue(options?.transcriptionText ?? "Quero agendar para amanhã");

  const sendTextMessageMock = vi.fn(async () => undefined);
  const downloadAudioMediaMock = vi.fn(async () => ({
    buffer: Buffer.from("fake-ogg-bytes"),
    mimeType: "audio/ogg"
  }));

  const fakeMetaAdapter: WhatsAppProviderAdapter = {
    parseInboundWebhook: (payload) => {
      return (payload as { messages?: unknown[] }).messages as ReturnType<
        WhatsAppProviderAdapter["parseInboundWebhook"]
      >;
    },
    downloadAudioMedia: downloadAudioMediaMock,
    sendTextMessage: sendTextMessageMock
  };

  const fakeEvolutionAdapter: WhatsAppProviderAdapter = {
    parseInboundWebhook: (payload) => {
      return (payload as { messages?: unknown[] }).messages as ReturnType<
        WhatsAppProviderAdapter["parseInboundWebhook"]
      >;
    },
    downloadAudioMedia: downloadAudioMediaMock,
    sendTextMessage: sendTextMessageMock
  };

  const orchestrator = new WhatsAppOrchestratorService(
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    audioTranscriptionService,
    {
      metaProvider: fakeMetaAdapter,
      evolutionProvider: fakeEvolutionAdapter,
      ...(options?.now ? { now: options.now } : {})
    }
  );

  return {
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    runTurnSpy,
    transcribeSpy,
    downloadAudioMediaMock,
    sendTextMessageMock,
    orchestrator,
    toolRegistry
  };
}

describe("WhatsAppOrchestratorService", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces fragmented messages and ignores duplicate externalMessageId", async () => {
    vi.useFakeTimers();
    const ctx = createTestContext({ aiReply: "Claro, vou verificar!" });
    const tenant = await ctx.tenantService.createTenant({
      name: "Clínica Vida",
      slug: "clinica-vida",
      whatsappConfig: {
        provider: "EVOLUTION",
        debounceMs: 4000,
        humanTakeoverMinutes: 45,
        evolutionBaseUrl: "https://evo.local",
        evolutionApiKey: "key",
        evolutionInstanceName: "vida"
      }
    });
    await ctx.agentService.createAgent({
      tenantId: tenant.id,
      name: "Atendente",
      instructions: "Ajude o cliente",
      model: "gemini-2.5-flash"
    });

    await ctx.orchestrator.handleInboundWebhook("EVOLUTION", "clinica-vida", {
      messages: [
        {
          externalMessageId: "msg-1",
          senderPhone: "5511999990000",
          fromMe: false,
          inputType: "text",
          text: "Oi",
          timestamp: 1000
        }
      ]
    }, {});

    // Duplicate retry of msg-1 must be ignored
    await ctx.orchestrator.handleInboundWebhook("EVOLUTION", "clinica-vida", {
      messages: [
        {
          externalMessageId: "msg-1",
          senderPhone: "5511999990000",
          fromMe: false,
          inputType: "text",
          text: "Oi",
          timestamp: 1000
        }
      ]
    }, {});

    await vi.advanceTimersByTimeAsync(2000);

    await ctx.orchestrator.handleInboundWebhook("EVOLUTION", "clinica-vida", {
      messages: [
        {
          externalMessageId: "msg-2",
          senderPhone: "5511999990000",
          fromMe: false,
          inputType: "text",
          text: "Quero marcar consulta",
          timestamp: 3000
        }
      ]
    }, {});

    expect(ctx.runTurnSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(4000);

    expect(ctx.runTurnSpy).toHaveBeenCalledTimes(1);
    expect(ctx.runTurnSpy.mock.calls[0]?.[0].userMessage).toBe(
      "Oi\nQuero marcar consulta"
    );
    expect(ctx.sendTextMessageMock).toHaveBeenCalledTimes(1);
    expect(ctx.sendTextMessageMock).toHaveBeenCalledWith(
      "5511999990000",
      "Claro, vou verificar!",
      expect.objectContaining({ provider: "EVOLUTION" })
    );

    const conversations = await ctx.conversationService.listConversationsByTenant(tenant.id);
    expect(conversations).toHaveLength(1);
    const messages = await ctx.conversationService.getMessages(
      tenant.id,
      conversations[0]!.id
    );
    expect(messages.map((m) => [m.role, m.content])).toEqual([
      ["user", "Oi"],
      ["user", "Quero marcar consulta"],
      ["assistant", "Claro, vou verificar!"]
    ]);

    ctx.orchestrator.clearPendingTimers();
  });

  it("pauses AI automatically when fromMe=true and records messages without replying", async () => {
    vi.useFakeTimers();
    let currentTime = new Date("2026-12-08T12:00:00Z");
    const ctx = createTestContext({ now: () => currentTime });

    const tenant = await ctx.tenantService.createTenant({
      name: "Clínica Paz",
      slug: "clinica-paz",
      whatsappConfig: {
        provider: "EVOLUTION",
        debounceMs: 1000,
        humanTakeoverMinutes: 45,
        evolutionBaseUrl: "https://evo.local",
        evolutionApiKey: "key",
        evolutionInstanceName: "paz"
      }
    });
    await ctx.agentService.createAgent({
      tenantId: tenant.id,
      name: "Atendente",
      instructions: "Ajude o cliente",
      model: "gemini-2.5-flash"
    });

    // Human attendant replies from WhatsApp Web (fromMe: true)
    await ctx.orchestrator.handleInboundWebhook("EVOLUTION", "clinica-paz", {
      messages: [
        {
          externalMessageId: "msg-human-1",
          senderPhone: "5511977776666",
          fromMe: true,
          inputType: "text",
          text: "Olá, aqui é a Ana da recepção!",
          timestamp: 1000
        }
      ]
    }, {});

    // Customer responds 5 minutes later (still within 45 min pause)
    currentTime = new Date("2026-12-08T12:05:00Z");
    await ctx.orchestrator.handleInboundWebhook("EVOLUTION", "clinica-paz", {
      messages: [
        {
          externalMessageId: "msg-lead-1",
          senderPhone: "5511977776666",
          fromMe: false,
          inputType: "text",
          text: "Oi Ana, tudo bem?",
          timestamp: 2000
        }
      ]
    }, {});

    await vi.advanceTimersByTimeAsync(5000);

    expect(ctx.runTurnSpy).not.toHaveBeenCalled();
    expect(ctx.sendTextMessageMock).not.toHaveBeenCalled();

    const conversations = await ctx.conversationService.listConversationsByTenant(tenant.id);
    expect(conversations[0]?.humanPausedUntil).toEqual(
      new Date("2026-12-08T12:45:00Z")
    );
    const messages = await ctx.conversationService.getMessages(
      tenant.id,
      conversations[0]!.id
    );
    expect(messages).toHaveLength(2);

    ctx.orchestrator.clearPendingTimers();
  });

  it("replies with fallback message and skips AgentEngine when audio transcription fails", async () => {
    vi.useFakeTimers();
    const ctx = createTestContext({
      transcriptionError: new Error("Unintelligible audio")
    });
    const tenant = await ctx.tenantService.createTenant({
      name: "Clínica Som",
      slug: "clinica-som",
      whatsappConfig: {
        provider: "META_CLOUD",
        debounceMs: 500,
        metaPhoneNumberId: "123",
        metaAccessToken: "tok"
      }
    });
    await ctx.agentService.createAgent({
      tenantId: tenant.id,
      name: "Atendente",
      instructions: "Ajude o cliente",
      model: "gemini-2.5-flash"
    });

    await ctx.orchestrator.handleInboundWebhook("META_CLOUD", "clinica-som", {
      messages: [
        {
          externalMessageId: "wamid-audio-fail",
          senderPhone: "5511955554444",
          fromMe: false,
          inputType: "audio",
          audioRef: { mediaId: "media-1", mimeType: "audio/ogg" },
          timestamp: 1000
        }
      ]
    }, {});

    await vi.advanceTimersByTimeAsync(1000);

    expect(ctx.runTurnSpy).not.toHaveBeenCalled();
    expect(ctx.sendTextMessageMock).toHaveBeenCalledWith(
      "5511955554444",
      expect.stringContaining("Não consegui entender ou processar o seu áudio"),
      expect.objectContaining({ provider: "META_CLOUD" })
    );
  });

  it("enforces 5 MB limit in AudioTranscriptionService", async () => {
    const service = new AudioTranscriptionService({ apiKey: "test-key" });
    const oversized = Buffer.alloc(MAX_AUDIO_BUFFER_BYTES + 1, 1);

    await expect(service.transcribe(oversized, "audio/ogg")).rejects.toThrow(
      /exceeds 5 MB limit/
    );
    await expect(service.transcribe(Buffer.alloc(0), "audio/ogg")).rejects.toThrow(
      /empty/
    );
  });

  it("supports admin GET/PUT /api/admin/tenants/:tenantId/whatsapp and Meta GET verify", async () => {
    const ctx = createTestContext();
    const app = createApp({
      tenantService: ctx.tenantService,
      agentService: ctx.agentService,
      conversationService: ctx.conversationService,
      agentEngineService: ctx.agentEngineService,
      sessionService: new ConversationSessionService(
        new InMemoryConversationSessionRepository()
      ),
      lockManager: new InMemoryConversationLockManager(),
      chatRateLimiter: new InMemoryIpRateLimiter({ maxRequests: 60, windowSeconds: 60 }),
      toolRegistry: ctx.toolRegistry,
      whatsAppOrchestratorService: ctx.orchestrator,
      adminApiKey: "secret-admin-key"
    });

    const tenant = await ctx.tenantService.createTenant({
      name: "Acme",
      slug: "acme"
    });

    const putRes = await app.inject({
      method: "PUT",
      url: `/api/admin/tenants/${tenant.id}/whatsapp`,
      headers: { "x-admin-api-key": "secret-admin-key" },
      payload: {
        provider: "META_CLOUD",
        debounceMs: 3000,
        humanTakeoverMinutes: 30,
        metaPhoneNumberId: "999888",
        metaAccessToken: "super-secret-meta-token-1234",
        metaVerifyToken: "my-verify-token-9999"
      }
    });

    expect(putRes.statusCode).toBe(200);
    const putBody = putRes.json() as { data: { metaAccessToken: string } };
    expect(putBody.data.metaAccessToken).toBe("••••1234");

    const verifyOk = await app.inject({
      method: "GET",
      url: "/api/webhooks/whatsapp/meta?hub.mode=subscribe&hub.verify_token=my-verify-token-9999&hub.challenge=123456"
    });
    expect(verifyOk.statusCode).toBe(200);
    expect(verifyOk.body).toBe("123456");

    const verifyFail = await app.inject({
      method: "GET",
      url: "/api/webhooks/whatsapp/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123456"
    });
    expect(verifyFail.statusCode).toBe(403);

    const sanitizeRes = await app.inject({
      method: "PUT",
      url: `/api/admin/tenants/${tenant.id}/whatsapp`,
      headers: { "x-admin-api-key": "secret-admin-key" },
      payload: {
        provider: "EVOLUTION",
        ignoredPhones: ["+55 (11) 98888-7777", "11988887777", "", "  "],
        ignoreGroups: true
      }
    });
    expect(sanitizeRes.statusCode).toBe(200);
    expect(
      (sanitizeRes.json() as { data: { ignoredPhones: string[]; ignoreGroups: boolean } })
        .data
    ).toMatchObject({
      ignoredPhones: ["5511988887777"],
      ignoreGroups: true
    });
  });

  it("silently ignores audio and text from ignoredPhones without calling transcription or AgentEngine", async () => {
    vi.useFakeTimers();
    const ctx = createTestContext();
    const tenant = await ctx.tenantService.createTenant({
      name: "Clínica Whitelist",
      slug: "clinica-whitelist",
      whatsappConfig: {
        provider: "EVOLUTION",
        debounceMs: 500,
        ignoredPhones: ["5511988887777"],
        ignoreGroups: true,
        evolutionBaseUrl: "https://evo.local",
        evolutionApiKey: "key",
        evolutionInstanceName: "whitelist"
      }
    });
    await ctx.agentService.createAgent({
      tenantId: tenant.id,
      name: "Atendente",
      instructions: "Ajude o cliente",
      model: "gemini-2.5-flash"
    });

    await ctx.orchestrator.handleInboundWebhook(
      "EVOLUTION",
      "clinica-whitelist",
      {
        messages: [
          {
            externalMessageId: "ignored-audio-1",
            senderPhone: "551188887777",
            fromMe: false,
            inputType: "audio",
            audioRef: { mediaId: "media-ignored", mimeType: "audio/ogg" },
            timestamp: 1000
          }
        ]
      },
      {}
    );

    await vi.advanceTimersByTimeAsync(1000);

    expect(ctx.downloadAudioMediaMock).not.toHaveBeenCalled();
    expect(ctx.transcribeSpy).not.toHaveBeenCalled();
    expect(ctx.runTurnSpy).not.toHaveBeenCalled();
    expect(ctx.sendTextMessageMock).not.toHaveBeenCalled();

    const conversations = await ctx.conversationService.listConversationsByTenant(
      tenant.id
    );
    expect(conversations).toHaveLength(0);
    ctx.orchestrator.clearPendingTimers();
  });

  it("silently ignores group messages (@g.us) when ignoreGroups is enabled", async () => {
    vi.useFakeTimers();
    const debugSpy = vi.fn();
    const ctx = createTestContext();
    const orchestratorWithLogger = new WhatsAppOrchestratorService(
      ctx.tenantService,
      ctx.agentService,
      ctx.conversationService,
      ctx.agentEngineService,
      new AudioTranscriptionService(),
      {
        evolutionProvider: ctx.orchestrator.getProvider("EVOLUTION"),
        logger: { debug: debugSpy }
      }
    );

    const tenant = await ctx.tenantService.createTenant({
      name: "Clínica Grupos",
      slug: "clinica-grupos",
      whatsappConfig: {
        provider: "EVOLUTION",
        debounceMs: 500,
        ignoreGroups: true,
        evolutionBaseUrl: "https://evo.local",
        evolutionApiKey: "key",
        evolutionInstanceName: "grupos"
      }
    });
    await ctx.agentService.createAgent({
      tenantId: tenant.id,
      name: "Atendente",
      instructions: "Ajude o cliente",
      model: "gemini-2.5-flash"
    });

    await orchestratorWithLogger.handleInboundWebhook(
      "EVOLUTION",
      "clinica-grupos",
      {
        messages: [
          {
            externalMessageId: "group-msg-1",
            senderPhone: "120363000000000000",
            remoteJid: "120363000000000000@g.us",
            isGroup: true,
            fromMe: false,
            inputType: "text",
            text: "Oi pessoal do grupo",
            timestamp: 1000
          }
        ]
      },
      {}
    );

    await vi.advanceTimersByTimeAsync(1000);

    expect(debugSpy).toHaveBeenCalledTimes(1);
    expect(ctx.runTurnSpy).not.toHaveBeenCalled();
    expect(ctx.sendTextMessageMock).not.toHaveBeenCalled();

    const conversations = await ctx.conversationService.listConversationsByTenant(
      tenant.id
    );
    expect(conversations).toHaveLength(0);
    orchestratorWithLogger.clearPendingTimers();
  });

  it("splits assistant reply by blank lines into sequential bubbles (capped at 3) with delay", async () => {
    vi.useFakeTimers();
    const ctx = createTestContext({
      aiReply:
        "Entendi perfeitamente!\n\n\n\nQual é o seu nome completo?\n\nE qual o melhor horário para falarmos?\n\nFico no aguardo."
    });

    const tenant = await ctx.tenantService.createTenant({
      name: "Clínica Progressiva",
      slug: "clinica-progressiva",
      whatsappConfig: {
        provider: "META_CLOUD",
        debounceMs: 500,
        metaPhoneNumberId: "12345",
        metaAccessToken: "token",
        metaVerifyToken: "verify"
      }
    });
    await ctx.agentService.createAgent({
      tenantId: tenant.id,
      name: "Atendente",
      instructions: "Ajude o cliente",
      model: "gemini-2.5-flash"
    });

    await ctx.orchestrator.handleInboundWebhook(
      "META_CLOUD",
      "clinica-progressiva",
      {
        messages: [
          {
            externalMessageId: "msg-bubbles-1",
            senderPhone: "5511999998888",
            fromMe: false,
            inputType: "text",
            text: "Oi, quero agendar",
            timestamp: 1000
          }
        ]
      },
      {}
    );

    await vi.advanceTimersByTimeAsync(500);
    expect(ctx.sendTextMessageMock).toHaveBeenCalledTimes(1);
    expect(ctx.sendTextMessageMock).toHaveBeenNthCalledWith(
      1,
      "5511999998888",
      "Entendi perfeitamente!",
      expect.objectContaining({ provider: "META_CLOUD" })
    );

    await vi.advanceTimersByTimeAsync(700);
    expect(ctx.sendTextMessageMock).toHaveBeenCalledTimes(2);
    expect(ctx.sendTextMessageMock).toHaveBeenNthCalledWith(
      2,
      "5511999998888",
      "Qual é o seu nome completo?",
      expect.objectContaining({ provider: "META_CLOUD" })
    );

    await vi.advanceTimersByTimeAsync(700);
    expect(ctx.sendTextMessageMock).toHaveBeenCalledTimes(3);
    expect(ctx.sendTextMessageMock).toHaveBeenNthCalledWith(
      3,
      "5511999998888",
      "E qual o melhor horário para falarmos?\n\nFico no aguardo.",
      expect.objectContaining({ provider: "META_CLOUD" })
    );

    ctx.orchestrator.clearPendingTimers();
  });
});
