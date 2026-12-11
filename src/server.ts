import { createApp, type AppDependencies } from "./app.js";
import { env } from "./config/env.js";
import { createPrismaClient, type PrismaDatabaseConnection } from "./infra/db/prisma.js";
import { AgentService } from "./modules/agents/agent.service.js";
import { PrismaAgentRepository } from "./modules/agents/prisma-agent.repository.js";
import { AgentEngineService } from "./modules/ai/agent-engine.service.js";
import { AIService } from "./modules/ai/ai.service.js";
import { GeminiProvider } from "./modules/ai/providers/gemini.provider.js";
import { PrismaTenantQuotaLimiter } from "./modules/ai/tenant-quota.limiter.js";
import { PostgresConversationLockManager } from "./modules/conversations/conversation-lock.js";
import { ConversationSessionService } from "./modules/conversations/conversation-session.service.js";
import { ConversationService } from "./modules/conversations/conversation.service.js";
import { PrismaConversationMessageRepository } from "./modules/conversations/prisma-conversation-message.repository.js";
import { PrismaConversationSessionRepository } from "./modules/conversations/prisma-conversation-session.repository.js";
import { HttpChannelOutboundDispatcher } from "./modules/channels/channel-outbound.dispatcher.js";
import { ChannelService } from "./modules/channels/channel.service.js";
import { PrismaChannelRepository } from "./modules/channels/prisma-channel.repository.js";
import { PrismaConversationRepository } from "./modules/conversations/prisma-conversation.repository.js";
import { KnowledgeService } from "./modules/knowledge/knowledge.service.js";
import { PrismaKnowledgeRepository } from "./modules/knowledge/prisma-knowledge.repository.js";
import { PrismaTenantRepository } from "./modules/tenants/prisma-tenant.repository.js";
import { TenantService } from "./modules/tenants/tenant.service.js";
import { getCurrentTimeTool } from "./modules/tools/examples/get-current-time.tool.js";
import { registerBusinessTools } from "./modules/tools/business-tools.js";
import { ToolRegistry } from "./modules/tools/tool.registry.js";
import { ToolService } from "./modules/tools/tool.service.js";
import { CalendarService } from "./modules/calendar/calendar.service.js";
import { FetchGoogleCalendarClient } from "./modules/calendar/google-calendar.client.js";
import { PrismaCalendarRepository } from "./modules/calendar/prisma-calendar.repository.js";
import { LeadService } from "./modules/leads/lead.service.js";
import { PrismaLeadRepository } from "./modules/leads/prisma-lead.repository.js";
import { FetchMercadoLivreClient } from "./modules/mercadolivre/mercado-livre.client.js";
import { MercadoLivreService } from "./modules/mercadolivre/mercado-livre.service.js";
import { PrismaMercadoLivreRepository } from "./modules/mercadolivre/prisma-mercado-livre.repository.js";
import { AudioTranscriptionService } from "./modules/whatsapp/audio-transcription.service.js";
import { WhatsAppOrchestratorService } from "./modules/whatsapp/whatsapp-orchestrator.service.js";
import { PrismaIpRateLimiter } from "./shared/http/rate-limit.js";

function createDatabaseDependencies(
  connection: PrismaDatabaseConnection
): Partial<AppDependencies> {
  const tenantRepository = new PrismaTenantRepository(connection.prisma);
  const tenantService = new TenantService(tenantRepository);
  const toolRegistry = new ToolRegistry();
  toolRegistry.register(getCurrentTimeTool);
  const agentRepository = new PrismaAgentRepository(connection.prisma);
  const agentService = new AgentService(agentRepository, tenantService, toolRegistry);
  const conversationRepository = new PrismaConversationRepository(connection.prisma);
  const messageRepository = new PrismaConversationMessageRepository(connection.prisma);
  const conversationService = new ConversationService(
    conversationRepository,
    messageRepository,
    tenantService,
    agentService
  );
  const sessionRepository = new PrismaConversationSessionRepository(connection.prisma);
  const sessionService = new ConversationSessionService(sessionRepository, {
    ttlSeconds: env.VISITOR_SESSION_TTL_SECONDS
  });
  const lockManager = new PostgresConversationLockManager(connection.pool);
  const chatRateLimiter = new PrismaIpRateLimiter(connection.prisma, {
    maxRequests: env.CHAT_RATE_LIMIT_MAX,
    windowSeconds: env.CHAT_RATE_LIMIT_WINDOW_SECONDS
  });
  const tenantQuotaLimiter = new PrismaTenantQuotaLimiter(connection.prisma, {
    maxRequests: env.TENANT_QUOTA_MAX_REQUESTS,
    windowSeconds: env.TENANT_QUOTA_WINDOW_SECONDS
  });
  const toolService = new ToolService(toolRegistry, conversationService, agentService);
  const aiService = new AIService([
    new GeminiProvider({
      apiKey: env.GEMINI_API_KEY,
      fallbackModel: env.GEMINI_FALLBACK_MODEL
    })
  ]);
  const knowledgeRepository = new PrismaKnowledgeRepository(connection.prisma);
  const knowledgeService = new KnowledgeService(knowledgeRepository, tenantService);
  const agentEngineService = new AgentEngineService(
    aiService,
    tenantService,
    agentService,
    conversationService,
    toolRegistry,
    toolService,
    { tenantQuotaLimiter, knowledgeService }
  );
  const channelRepository = new PrismaChannelRepository(connection.prisma);
  const channelService = new ChannelService(
    channelRepository,
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    new HttpChannelOutboundDispatcher()
  );
  const leadService = new LeadService(
    new PrismaLeadRepository(connection.prisma),
    tenantService
  );
  const calendarService = new CalendarService(
    new PrismaCalendarRepository(connection.prisma),
    tenantService,
    new FetchGoogleCalendarClient({
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: env.GOOGLE_REDIRECT_URI
    }),
    {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: env.GOOGLE_REDIRECT_URI,
      stateSecret: env.ADMIN_API_KEY,
      adminFrontendUrl: env.ADMIN_FRONTEND_URL
    }
  );
  registerBusinessTools(toolRegistry, {
    conversationService,
    leadService,
    calendarService
  });
  const mercadoLivreService = new MercadoLivreService(
    new PrismaMercadoLivreRepository(connection.prisma),
    tenantService,
    agentService,
    conversationService,
    aiService,
    agentEngineService,
    knowledgeService,
    new FetchMercadoLivreClient({
      clientId: env.MELI_CLIENT_ID,
      clientSecret: env.MELI_CLIENT_SECRET,
      redirectUri: env.MELI_REDIRECT_URI
    }),
    {
      clientId: env.MELI_CLIENT_ID,
      clientSecret: env.MELI_CLIENT_SECRET,
      redirectUri: env.MELI_REDIRECT_URI,
      stateSecret: env.ADMIN_API_KEY,
      adminFrontendUrl: env.ADMIN_FRONTEND_URL
    }
  );
  const whatsAppOrchestratorService = new WhatsAppOrchestratorService(
    tenantService,
    agentService,
    conversationService,
    agentEngineService,
    new AudioTranscriptionService({ apiKey: env.GEMINI_API_KEY })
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

async function start() {
  const databaseUrl = env.DATABASE_URL?.trim();
  const connection = databaseUrl ? createPrismaClient(databaseUrl) : null;
  const dependencies = connection ? createDatabaseDependencies(connection) : undefined;
  const app = createApp({
    ...(dependencies ?? {}),
    adminApiKey: env.ADMIN_API_KEY,
    nodeEnv: env.NODE_ENV,
    geminiApiKey: env.GEMINI_API_KEY,
    trustProxy: env.TRUST_PROXY,
    corsAllowedOrigins: env.CORS_ALLOWED_ORIGINS,
    adminFrontendUrl: env.ADMIN_FRONTEND_URL
  });

  const shutdown = async () => {
    await app.close();
    if (connection) {
      await connection.disconnect();
    }
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  try {
    await app.listen({
      port: env.PORT,
      host: env.HOST
    });
  } catch (error) {
    app.log.error(error);
    if (connection) {
      await connection.disconnect();
    }
    process.exit(1);
  }
}

start();
