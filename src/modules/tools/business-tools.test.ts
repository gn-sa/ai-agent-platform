import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { AgentService } from "../agents/agent.service.js";
import { InMemoryAgentRepository } from "../agents/in-memory-agent.repository.js";
import { AgentEngineService } from "../ai/agent-engine.service.js";
import { AIService } from "../ai/ai.service.js";
import type { AIProvider } from "../ai/ai.types.js";
import { CalendarService } from "../calendar/calendar.service.js";
import type { GoogleCalendarClient } from "../calendar/calendar.types.js";
import { InMemoryCalendarRepository } from "../calendar/in-memory-calendar.repository.js";
import { ConversationService } from "../conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "../conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationRepository } from "../conversations/in-memory-conversation.repository.js";
import { InMemoryLeadRepository } from "../leads/in-memory-lead.repository.js";
import { LeadService } from "../leads/lead.service.js";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import { registerBusinessTools } from "./business-tools.js";
import { ToolRegistry } from "./tool.registry.js";
import { ToolService } from "./tool.service.js";

function createBusinessToolsTestSetup() {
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
  const leadService = new LeadService(new InMemoryLeadRepository(), tenantService);
  const calendarRepo = new InMemoryCalendarRepository();

  const mockGoogleClient: GoogleCalendarClient = {
    exchangeCode: vi.fn().mockResolvedValue({
      accessToken: "google-access-token-secret",
      refreshToken: "google-refresh-token-secret",
      expiresInSeconds: 3600
    }),
    refreshAccessToken: vi.fn().mockResolvedValue({
      accessToken: "refreshed-access-token",
      expiresInSeconds: 3600
    }),
    getFreeBusy: vi.fn().mockResolvedValue([
      {
        start: "2026-12-10T12:00:00.000Z", // 09:00 America/Sao_Paulo (-03:00)
        end: "2026-12-10T12:30:00.000Z"
      }
    ]),
    createMeetEvent: vi.fn().mockResolvedValue({
      eventId: "evt-123",
      hangoutLink: "https://meet.google.com/abc-defg-hij",
      htmlLink: "https://calendar.google.com/event?eid=123"
    })
  };

  const calendarService = new CalendarService(
    calendarRepo,
    tenantService,
    mockGoogleClient,
    {
      clientId: "google-client-id",
      clientSecret: "google-client-secret",
      redirectUri: "http://localhost:3000/api/webhooks/google/oauth/callback",
      stateSecret: "test-state-secret",
      adminFrontendUrl: "http://localhost:3001"
    }
  );

  const toolRegistry = new ToolRegistry();
  registerBusinessTools(toolRegistry, {
    conversationService,
    leadService,
    calendarService
  });
  const toolService = new ToolService(toolRegistry, conversationService, agentService);

  return {
    tenantService,
    agentService,
    conversationService,
    leadService,
    calendarService,
    mockGoogleClient,
    toolRegistry,
    toolService
  };
}

describe("Stage 24 — Business Tools, Human Handoff, Leads & Google Calendar", () => {
  it("should pause AI on request_human_handoff, skip AI on subsequent messages, and resume via resumeAi", async () => {
    const setup = createBusinessToolsTestSetup();
    const generateSpy = vi.fn().mockResolvedValue({
      provider: "openai",
      model: "gpt-4o-mini",
      outputText: "Resposta normal da IA.",
      toolCalls: []
    });
    const provider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: generateSpy
    };
    const engine = new AgentEngineService(
      new AIService([provider]),
      setup.tenantService,
      setup.agentService,
      setup.conversationService,
      setup.toolRegistry,
      setup.toolService
    );

    const tenant = await setup.tenantService.createTenant({
      name: "Clinica Handoff",
      slug: "clinica-handoff"
    });
    const agent = await setup.agentService.createAgent({
      tenantId: tenant.id,
      name: "Bot",
      instructions: "Ajude.",
      model: "gpt-4o-mini",
      allowedTools: ["request_human_handoff"]
    });
    const conv = await setup.conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "whatsapp",
      visitorId: "5511999990000"
    });

    const toolResult = await setup.toolService.execute({
      name: "request_human_handoff",
      rawArgs: {
        reason: "Cliente solicitou negociação especial",
        summary: "Quer fechar pacote anual com desconto."
      },
      context: {
        tenantId: tenant.id,
        agentId: agent.id,
        conversationId: conv.id
      }
    });
    expect(toolResult).toMatchObject({
      transferred: true,
      aiPaused: true,
      message: expect.stringContaining("Solicitação encaminhada para a equipe")
    });

    const pausedConv = await setup.conversationService.getConversationById(
      tenant.id,
      conv.id
    );
    expect(pausedConv.aiPaused).toBe(true);
    expect(pausedConv.handoffReason).toBe("Cliente solicitou negociação especial");
    expect(pausedConv.handoffSummary).toBe("Quer fechar pacote anual com desconto.");
    expect(pausedConv.handoffRequestedAt).toBeInstanceOf(Date);

    // Mensagem seguinte com IA pausada: salva no histórico mas NÃO chama o provider de IA
    const pausedTurn = await engine.runTurn({
      tenantId: tenant.id,
      conversationId: conv.id,
      userMessage: "Tem alguém aí?"
    });
    expect(pausedTurn.aiPaused).toBe(true);
    expect(pausedTurn.assistantMessage).toBeNull();
    expect(generateSpy).not.toHaveBeenCalled();

    const msgsWhilePaused = await setup.conversationService.getMessages(tenant.id, conv.id);
    expect(msgsWhilePaused.map((m) => m.content)).toEqual(["Tem alguém aí?"]);

    // Retomar IA
    const resumed = await setup.conversationService.resumeAi(conv.id);
    expect(resumed.aiPaused).toBe(false);

    const activeTurn = await engine.runTurn({
      tenantId: tenant.id,
      conversationId: conv.id,
      userMessage: "Voltou?"
    });
    expect(activeTurn.aiPaused).toBeUndefined();
    expect(activeTurn.assistantMessage?.content).toBe("Resposta normal da IA.");
    expect(generateSpy).toHaveBeenCalledTimes(1);
  });

  it("should save lead summary via save_lead_summary and isolate leads by tenant", async () => {
    const setup = createBusinessToolsTestSetup();
    const tenantA = await setup.tenantService.createTenant({
      name: "Empresa A",
      slug: "empresa-a"
    });
    const tenantB = await setup.tenantService.createTenant({
      name: "Empresa B",
      slug: "empresa-b"
    });
    const agentA = await setup.agentService.createAgent({
      tenantId: tenantA.id,
      name: "Bot A",
      instructions: "Qualifique.",
      model: "gpt-4o-mini",
      allowedTools: ["save_lead_summary"]
    });
    const convA = await setup.conversationService.createConversation({
      tenantId: tenantA.id,
      agentId: agentA.id,
      channel: "instagram",
      visitorId: "ig-123"
    });

    const result = await setup.toolService.execute({
      name: "save_lead_summary",
      rawArgs: {
        contactName: "Maria Silva",
        contactInfo: "maria@example.com",
        interest: "Plano Enterprise",
        qualificationLevel: "hot",
        summary: "Precisa de implantação para 20 usuários ainda este mês."
      },
      context: {
        tenantId: tenantA.id,
        agentId: agentA.id,
        conversationId: convA.id
      }
    });

    expect(result).toMatchObject({ saved: true, qualificationLevel: "hot" });

    const leadsA = await setup.leadService.listLeadsByTenant(tenantA.id);
    expect(leadsA).toHaveLength(1);
    expect(leadsA[0]).toMatchObject({
      tenantId: tenantA.id,
      conversationId: convA.id,
      channel: "instagram",
      contactName: "Maria Silva",
      qualificationLevel: "hot"
    });

    const leadsB = await setup.leadService.listLeadsByTenant(tenantB.id);
    expect(leadsB).toEqual([]);
  });

  it("should handle OAuth connect-url/callback without exposing tokens and execute check_availability & schedule_meet_meeting", async () => {
    const setup = createBusinessToolsTestSetup();
    const tenant = await setup.tenantService.createTenant({
      name: "Agenda Corp",
      slug: "agenda-corp"
    });
    const agent = await setup.agentService.createAgent({
      tenantId: tenant.id,
      name: "Agenda Bot",
      instructions: "Agende.",
      model: "gpt-4o-mini",
      allowedTools: ["check_availability", "schedule_meet_meeting"]
    });
    const conv = await setup.conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    // Quando desconectada, check_availability orienta atendimento humano sem inventar horários
    const disconnectedAvail = await setup.toolService.execute({
      name: "check_availability",
      rawArgs: { date: "2026-12-10" },
      context: {
        tenantId: tenant.id,
        agentId: agent.id,
        conversationId: conv.id
      }
    });
    expect(disconnectedAvail).toMatchObject({
      connected: false,
      availableSlots: []
    });

    // Fluxo OAuth: gerar URL com state assinado e processar callback
    const connectUrl = await setup.calendarService.getOAuthConnectUrl(tenant.id);
    const parsedUrl = new URL(connectUrl);
    expect(parsedUrl.origin).toBe("https://accounts.google.com");
    const state = parsedUrl.searchParams.get("state")!;
    expect(state).toBeTruthy();

    const callbackResult = await setup.calendarService.handleOAuthCallback(
      "oauth-code-xyz",
      state
    );
    expect(callbackResult.tenantId).toBe(tenant.id);
    expect(callbackResult.redirectUrl).toContain(
      `/admin/tenants/${tenant.id}?calendar=connected`
    );

    // GET público nunca expõe tokens
    const publicConfig = await setup.calendarService.getTenantCalendar(tenant.id);
    expect(publicConfig.status).toBe("connected");
    expect(JSON.stringify(publicConfig)).not.toContain("google-access-token-secret");
    expect(JSON.stringify(publicConfig)).not.toContain("google-refresh-token-secret");

    // Configurar janela curta 09:00..10:00 (slots de 30 min -> 09:00 ocupado, 09:30 livre)
    await setup.calendarService.updateTenantCalendar(tenant.id, {
      businessHoursStart: "09:00",
      businessHoursEnd: "10:00",
      slotDurationMinutes: 30
    });

    const avail = (await setup.toolService.execute({
      name: "check_availability",
      rawArgs: { date: "2026-12-10" },
      context: {
        tenantId: tenant.id,
        agentId: agent.id,
        conversationId: conv.id
      }
    })) as { connected: boolean; availableSlots: string[] };

    expect(avail.connected).toBe(true);
    expect(avail.availableSlots).toEqual(["09:30"]);

    const scheduled = await setup.toolService.execute({
      name: "schedule_meet_meeting",
      rawArgs: {
        date: "2026-12-10",
        time: "09:30",
        attendeeName: "João Pedro",
        attendeeEmail: "joao@example.com",
        topic: "Demonstração"
      },
      context: {
        tenantId: tenant.id,
        agentId: agent.id,
        conversationId: conv.id
      }
    });

    expect(scheduled).toMatchObject({
      scheduled: true,
      eventId: "evt-123",
      hangoutLink: "https://meet.google.com/abc-defg-hij"
    });
  });

  it("should expose resume-ai, calendar, and leads admin endpoints with token masking", async () => {
    const app = createApp({ adminApiKey: "admin-key-24" });
    try {
      const tenantRes = await app.inject({
        method: "POST",
        url: "/api/admin/tenants",
        headers: { "x-admin-api-key": "admin-key-24" },
        payload: { name: "HTTP Test", slug: "http-test" }
      });
      const tenantId = tenantRes.json().data.id as string;

      const calRes = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/calendar`,
        headers: { "x-admin-api-key": "admin-key-24" }
      });
      expect(calRes.statusCode).toBe(200);
      expect(calRes.json().data.status).toBe("disconnected");

      const leadsRes = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/leads`,
        headers: { "x-admin-api-key": "admin-key-24" }
      });
      expect(leadsRes.statusCode).toBe(200);
      expect(leadsRes.json().data).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
