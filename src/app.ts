import Fastify from "fastify";
import { registerAgentAdminRoutes } from "./modules/agents/agent.routes.js";
import { AgentService } from "./modules/agents/agent.service.js";
import { InMemoryAgentRepository } from "./modules/agents/in-memory-agent.repository.js";
import { AgentEngineService } from "./modules/ai/agent-engine.service.js";
import { AIService } from "./modules/ai/ai.service.js";
import { registerModelAdminRoutes } from "./modules/ai/model.routes.js";
import { GeminiProvider } from "./modules/ai/providers/gemini.provider.js";
import { registerPublicChatRoutes } from "./modules/channels/chat.routes.js";
import { HttpChannelOutboundDispatcher } from "./modules/channels/channel-outbound.dispatcher.js";
import {
  registerChannelAdminRoutes,
  registerChannelWebhookRoutes
} from "./modules/channels/channel.routes.js";
import { ChannelService } from "./modules/channels/channel.service.js";
import { InMemoryChannelRepository } from "./modules/channels/in-memory-channel.repository.js";
import {
  InMemoryConversationLockManager,
  type ConversationLockManager
} from "./modules/conversations/conversation-lock.js";
import { ConversationSessionService } from "./modules/conversations/conversation-session.service.js";
import { registerConversationAdminRoutes } from "./modules/conversations/conversation.routes.js";
import { ConversationService } from "./modules/conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "./modules/conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationSessionRepository } from "./modules/conversations/in-memory-conversation-session.repository.js";
import { InMemoryConversationRepository } from "./modules/conversations/in-memory-conversation.repository.js";
import { InMemoryKnowledgeRepository } from "./modules/knowledge/in-memory-knowledge.repository.js";
import { registerKnowledgeAdminRoutes } from "./modules/knowledge/knowledge.routes.js";
import { KnowledgeService } from "./modules/knowledge/knowledge.service.js";
import { InMemoryTenantRepository } from "./modules/tenants/in-memory-tenant.repository.js";
import { registerTenantAdminRoutes } from "./modules/tenants/tenant.routes.js";
import { TenantService } from "./modules/tenants/tenant.service.js";
import { getCurrentTimeTool } from "./modules/tools/examples/get-current-time.tool.js";
import { registerBusinessTools } from "./modules/tools/business-tools.js";
import { ToolRegistry } from "./modules/tools/tool.registry.js";
import { registerToolAdminRoutes } from "./modules/tools/tool.routes.js";
import { ToolService } from "./modules/tools/tool.service.js";
import { CalendarService } from "./modules/calendar/calendar.service.js";
import {
  registerCalendarAdminRoutes,
  registerGoogleOAuthWebhookRoutes,
  registerPublicCalendarConnectRoutes
} from "./modules/calendar/calendar.routes.js";
import { FetchGoogleCalendarClient } from "./modules/calendar/google-calendar.client.js";
import { InMemoryCalendarRepository } from "./modules/calendar/in-memory-calendar.repository.js";
import { InMemoryLeadRepository } from "./modules/leads/in-memory-lead.repository.js";
import { registerLeadAdminRoutes } from "./modules/leads/lead.routes.js";
import { LeadService } from "./modules/leads/lead.service.js";
import { InMemoryMercadoLivreRepository } from "./modules/mercadolivre/in-memory-mercado-livre.repository.js";
import { FetchMercadoLivreClient } from "./modules/mercadolivre/mercado-livre.client.js";
import {
  registerMercadoLivreAdminRoutes,
  registerMercadoLivreWebhookRoutes
} from "./modules/mercadolivre/mercado-livre.routes.js";
import { MercadoLivreService } from "./modules/mercadolivre/mercado-livre.service.js";
import { AudioTranscriptionService } from "./modules/whatsapp/audio-transcription.service.js";
import { WhatsAppOrchestratorService } from "./modules/whatsapp/whatsapp-orchestrator.service.js";
import {
  registerWhatsAppAdminRoutes,
  registerWhatsAppWebhookRoutes
} from "./modules/whatsapp/whatsapp.routes.js";
import { registerAdminAuthHook } from "./shared/http/admin-auth.js";
import { registerErrorHandler } from "./shared/http/error-handler.js";
import {
  InMemoryIpRateLimiter,
  registerChatRateLimitHook,
  type IpRateLimiter
} from "./shared/http/rate-limit.js";

export interface AppDependencies {
  tenantService: TenantService;
  agentService: AgentService;
  conversationService: ConversationService;
  agentEngineService: AgentEngineService;
  sessionService: ConversationSessionService;
  lockManager: ConversationLockManager;
  chatRateLimiter: IpRateLimiter;
  toolRegistry: ToolRegistry;
  aiService?: AIService | undefined;
  knowledgeService?: KnowledgeService | undefined;
  channelService?: ChannelService | undefined;
  leadService?: LeadService | undefined;
  calendarService?: CalendarService | undefined;
  mercadoLivreService?: MercadoLivreService | undefined;
  whatsAppOrchestratorService?: WhatsAppOrchestratorService | undefined;
  adminFrontendUrl?: string | undefined;
  adminApiKey?: string | undefined;
  nodeEnv?: string | undefined;
  geminiApiKey?: string | undefined;
  trustProxy?: boolean | undefined;
  corsAllowedOrigins?: string[] | undefined;
}

function createDefaultDependencies(geminiApiKey?: string): AppDependencies {
  const tenantRepository = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepository);
  const toolRegistry = new ToolRegistry();
  toolRegistry.register(getCurrentTimeTool);
  const agentRepository = new InMemoryAgentRepository();
  const agentService = new AgentService(agentRepository, tenantService, toolRegistry);
  const conversationRepository = new InMemoryConversationRepository();
  const messageRepository = new InMemoryConversationMessageRepository();
  const conversationService = new ConversationService(
    conversationRepository,
    messageRepository,
    tenantService,
    agentService
  );
  const sessionRepository = new InMemoryConversationSessionRepository();
  const sessionService = new ConversationSessionService(sessionRepository);
  const lockManager = new InMemoryConversationLockManager();
  const chatRateLimiter = new InMemoryIpRateLimiter({
    maxRequests: 60,
    windowSeconds: 60
  });
  const toolService = new ToolService(toolRegistry, conversationService, agentService);
  const aiService = new AIService([
    new GeminiProvider({ apiKey: geminiApiKey })
  ]);
  const knowledgeRepository = new InMemoryKnowledgeRepository();
  const knowledgeService = new KnowledgeService(knowledgeRepository, tenantService);
  const agentEngineService = new AgentEngineService(
    aiService,
    tenantService,
    agentService,
    conversationService,
    toolRegistry,
    toolService,
    { knowledgeService }
  );
  const channelRepository = new InMemoryChannelRepository();
  const channelService = new ChannelService(
    channelRepository,
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    new HttpChannelOutboundDispatcher()
  );
  const leadService = new LeadService(new InMemoryLeadRepository(), tenantService);
  const calendarService = new CalendarService(
    new InMemoryCalendarRepository(),
    tenantService,
    new FetchGoogleCalendarClient({})
  );
  registerBusinessTools(toolRegistry, {
    conversationService,
    leadService,
    calendarService
  });
  const mercadoLivreService = new MercadoLivreService(
    new InMemoryMercadoLivreRepository(),
    tenantService,
    agentService,
    conversationService,
    aiService,
    agentEngineService,
    knowledgeService,
    new FetchMercadoLivreClient({})
  );
  const audioTranscriptionService = new AudioTranscriptionService({
    apiKey: geminiApiKey
  });
  const whatsAppOrchestratorService = new WhatsAppOrchestratorService(
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    audioTranscriptionService
  );

  return {
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    sessionService,
    lockManager,
    chatRateLimiter,
    toolRegistry,
    aiService,
    knowledgeService,
    channelService,
    leadService,
    calendarService,
    mercadoLivreService,
    whatsAppOrchestratorService
  };
}

export function createApp(dependencies?: Partial<AppDependencies>) {
  const hasAllCoreServices =
    dependencies?.tenantService &&
    dependencies?.agentService &&
    dependencies?.conversationService &&
    dependencies?.agentEngineService &&
    dependencies?.sessionService &&
    dependencies?.lockManager &&
    dependencies?.chatRateLimiter &&
    dependencies?.toolRegistry;

  const defaults = hasAllCoreServices
    ? null
    : createDefaultDependencies(dependencies?.geminiApiKey);

  const tenantService = dependencies?.tenantService ?? defaults!.tenantService;
  const agentService = dependencies?.agentService ?? defaults!.agentService;
  const conversationService =
    dependencies?.conversationService ?? defaults!.conversationService;
  const agentEngineService =
    dependencies?.agentEngineService ?? defaults!.agentEngineService;
  const sessionService = dependencies?.sessionService ?? defaults!.sessionService;
  const lockManager = dependencies?.lockManager ?? defaults!.lockManager;
  const chatRateLimiter = dependencies?.chatRateLimiter ?? defaults!.chatRateLimiter;
  const toolRegistry = dependencies?.toolRegistry ?? defaults!.toolRegistry;
  const aiService =
    dependencies?.aiService ??
    defaults?.aiService ??
    new AIService([
      new GeminiProvider({ apiKey: dependencies?.geminiApiKey })
    ]);
  const knowledgeService =
    dependencies?.knowledgeService ??
    (dependencies?.tenantService
      ? new KnowledgeService(new InMemoryKnowledgeRepository(), tenantService)
      : defaults!.knowledgeService!);
  const channelService =
    dependencies?.channelService ??
    (dependencies?.tenantService ||
    dependencies?.agentService ||
    dependencies?.conversationService ||
    dependencies?.agentEngineService
      ? new ChannelService(
          new InMemoryChannelRepository(),
          tenantService,
          agentService,
          conversationService,
          agentEngineService,
          new HttpChannelOutboundDispatcher()
        )
      : defaults!.channelService!);
  const leadService =
    dependencies?.leadService ??
    (dependencies?.tenantService
      ? new LeadService(new InMemoryLeadRepository(), tenantService)
      : defaults!.leadService!);
  const calendarService =
    dependencies?.calendarService ??
    (dependencies?.tenantService
      ? new CalendarService(
          new InMemoryCalendarRepository(),
          tenantService,
          new FetchGoogleCalendarClient({})
        )
      : defaults!.calendarService!);
  const mercadoLivreService =
    dependencies?.mercadoLivreService ??
    (dependencies?.tenantService
      ? new MercadoLivreService(
          new InMemoryMercadoLivreRepository(),
          tenantService,
          agentService,
          conversationService,
          aiService,
          agentEngineService,
          knowledgeService,
          new FetchMercadoLivreClient({})
        )
      : defaults!.mercadoLivreService!);
  const whatsAppOrchestratorService =
    dependencies?.whatsAppOrchestratorService ??
    defaults?.whatsAppOrchestratorService ??
    new WhatsAppOrchestratorService(
      tenantService,
      agentService,
      conversationService,
      agentEngineService,
      new AudioTranscriptionService({ apiKey: dependencies?.geminiApiKey })
    );

  const trimmedKey = dependencies?.adminApiKey?.trim();
  const corsAllowedOrigins = dependencies?.corsAllowedOrigins ?? [];

  if (dependencies?.nodeEnv === "production" && (!trimmedKey || trimmedKey.length === 0)) {
    throw new Error("ADMIN_API_KEY is required when running in production");
  }

  if (dependencies?.nodeEnv === "production" && corsAllowedOrigins.includes("*")) {
    throw new Error("Wildcard (*) CORS origin is not allowed in production");
  }

  const app = Fastify({
    trustProxy: dependencies?.trustProxy ?? false,
    logger: {
      redact: [
        "req.headers['x-admin-api-key']",
        "req.headers['x-visitor-session']"
      ]
    }
  });

  const normalizedConfiguredOrigins = new Set(
    corsAllowedOrigins
      .map((entry) => entry.trim().replace(/\/+$/, "").toLowerCase())
      .filter((entry) => entry.length > 0)
  );
  const alwaysAllowedOrigins = new Set<string>([
    "https://ai-agent-platform-gn-sa.vercel.app"
  ]);
  const normalizedAdminFrontendUrl = dependencies?.adminFrontendUrl
    ?.trim()
    .replace(/\/+$/, "")
    .toLowerCase();

  if (normalizedAdminFrontendUrl) {
    alwaysAllowedOrigins.add(normalizedAdminFrontendUrl);
  }

  app.addHook("onRequest", async (request, reply) => {
    const originHeader = request.headers.origin;

    if (typeof originHeader === "string" && originHeader.trim().length > 0) {
      const normalizedOrigin = originHeader.trim().replace(/\/+$/, "").toLowerCase();
      const isAllowed =
        alwaysAllowedOrigins.has(normalizedOrigin) ||
        normalizedConfiguredOrigins.size === 0 ||
        normalizedConfiguredOrigins.has("*") ||
        normalizedConfiguredOrigins.has(normalizedOrigin);

      if (isAllowed) {
        reply.header("Access-Control-Allow-Origin", originHeader);
        reply.header("Vary", "Origin");
        reply.header(
          "Access-Control-Allow-Methods",
          "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        );
        reply.header(
          "Access-Control-Allow-Headers",
          "Content-Type, Authorization, x-api-key, x-admin-api-key, x-visitor-session, x-connect-token"
        );
      }
    }

    if (request.method === "OPTIONS") {
      return reply.status(204).send();
    }
  });

  registerErrorHandler(app);

  app.get("/health", async () => {
    return {
      status: "ok",
      service: "ai-agent-platform"
    };
  });

  app.register(
    async (chatApp) => {
      registerChatRateLimitHook(chatApp, chatRateLimiter);
      registerPublicChatRoutes(chatApp, {
        tenantService,
        agentService,
        conversationService,
        agentEngineService,
        sessionService,
        lockManager,
        adminFrontendUrl: dependencies?.adminFrontendUrl
      });
    },
    { prefix: "/api/chat" }
  );

  app.register(
    async (publicApp) => {
      registerPublicCalendarConnectRoutes(publicApp, calendarService);
    },
    { prefix: "/api/public" }
  );

  app.register(
    async (webhookApp) => {
      registerChannelWebhookRoutes(webhookApp, channelService);
      registerGoogleOAuthWebhookRoutes(webhookApp, calendarService);
      registerMercadoLivreWebhookRoutes(webhookApp, mercadoLivreService);
      registerWhatsAppWebhookRoutes(webhookApp, whatsAppOrchestratorService);
    },
    { prefix: "/api/webhooks" }
  );

  app.register(
    async (adminApp) => {
      registerAdminAuthHook(adminApp, trimmedKey);
      registerTenantAdminRoutes(adminApp, tenantService);
      registerAgentAdminRoutes(adminApp, agentService);
      registerConversationAdminRoutes(adminApp, conversationService);
      registerToolAdminRoutes(adminApp, toolRegistry);
      registerModelAdminRoutes(adminApp, aiService);
      registerKnowledgeAdminRoutes(adminApp, knowledgeService);
      registerChannelAdminRoutes(adminApp, channelService);
      registerLeadAdminRoutes(adminApp, leadService);
      registerCalendarAdminRoutes(adminApp, calendarService);
      registerMercadoLivreAdminRoutes(adminApp, mercadoLivreService);
      registerWhatsAppAdminRoutes(adminApp, tenantService);
    },
    { prefix: "/api/admin" }
  );

  return app;
}
