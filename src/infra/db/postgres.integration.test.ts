import "dotenv/config";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AgentService } from "../../modules/agents/agent.service.js";
import { PrismaAgentRepository } from "../../modules/agents/prisma-agent.repository.js";
import { ConversationNotFoundError } from "../../modules/conversations/conversation.errors.js";
import { ConversationService } from "../../modules/conversations/conversation.service.js";
import { PrismaConversationMessageRepository } from "../../modules/conversations/prisma-conversation-message.repository.js";
import { PrismaConversationRepository } from "../../modules/conversations/prisma-conversation.repository.js";
import { PrismaTenantRepository } from "../../modules/tenants/prisma-tenant.repository.js";
import { TenantAlreadyExistsError } from "../../modules/tenants/tenant.errors.js";
import { TenantService } from "../../modules/tenants/tenant.service.js";
import { TenantConsumptionLimitError } from "../../modules/ai/ai.errors.js";
import { PrismaTenantQuotaLimiter } from "../../modules/ai/tenant-quota.limiter.js";
import {
  ConversationBusyError,
  PostgresConversationLockManager
} from "../../modules/conversations/conversation-lock.js";
import { ConversationSessionService } from "../../modules/conversations/conversation-session.service.js";
import { PrismaConversationSessionRepository } from "../../modules/conversations/prisma-conversation-session.repository.js";
import { PrismaIpRateLimiter } from "../../shared/http/rate-limit.js";
import { PrismaChannelRepository } from "../../modules/channels/prisma-channel.repository.js";
import { PrismaCalendarRepository } from "../../modules/calendar/prisma-calendar.repository.js";
import { PrismaKnowledgeRepository } from "../../modules/knowledge/prisma-knowledge.repository.js";
import { PrismaLeadRepository } from "../../modules/leads/prisma-lead.repository.js";
import { PrismaMercadoLivreRepository } from "../../modules/mercadolivre/prisma-mercado-livre.repository.js";
import { createPrismaClient, type PrismaDatabaseConnection } from "./prisma.js";

function resolveTestDatabaseUrl(): string {
  const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();

  if (!testDatabaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required to run PostgreSQL integration tests. Do not reuse DATABASE_URL."
    );
  }

  const appDatabaseUrl = process.env.DATABASE_URL?.trim();
  if (appDatabaseUrl && testDatabaseUrl === appDatabaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL must point to a dedicated test database, different from DATABASE_URL."
    );
  }

  return testDatabaseUrl;
}

describe("PostgreSQL repositories integration", () => {
  let connection: PrismaDatabaseConnection;
  let tenantService: TenantService;
  let agentService: AgentService;
  let conversationService: ConversationService;

  beforeAll(async () => {
    const testDatabaseUrl = resolveTestDatabaseUrl();
    connection = createPrismaClient(testDatabaseUrl);
    const tenantRepo = new PrismaTenantRepository(connection.prisma);
    const agentRepo = new PrismaAgentRepository(connection.prisma);
    const conversationRepo = new PrismaConversationRepository(connection.prisma);
    const messageRepo = new PrismaConversationMessageRepository(connection.prisma);

    tenantService = new TenantService(tenantRepo);
    agentService = new AgentService(agentRepo, tenantService);
    conversationService = new ConversationService(
      conversationRepo,
      messageRepo,
      tenantService,
      agentService
    );
  });

  beforeEach(async () => {
    await connection.prisma.tenantMercadoLivreIntegration.deleteMany();
    await connection.prisma.leadSummary.deleteMany();
    await connection.prisma.tenantCalendarIntegration.deleteMany();
    await connection.prisma.channelConnection.deleteMany();
    await connection.prisma.knowledgeChunk.deleteMany();
    await connection.prisma.knowledgeDocument.deleteMany();
    await connection.prisma.conversationSession.deleteMany();
    await connection.prisma.tenantUsageWindow.deleteMany();
    await connection.prisma.ipRateLimitWindow.deleteMany();
    await connection.prisma.conversationMessage.deleteMany();
    await connection.prisma.conversation.deleteMany();
    await connection.prisma.agent.deleteMany();
    await connection.prisma.tenant.deleteMany();
  });

  afterAll(async () => {
    if (connection) {
      await connection.disconnect();
    }
  });

  it("should create and query tenants and enforce unique slug", async () => {
    const tenant = await tenantService.createTenant({
      name: "Acme PG",
      slug: "acme-pg"
    });

    await expect(tenantService.resolveById(tenant.id)).resolves.toMatchObject({
      id: tenant.id,
      slug: "acme-pg"
    });
    await expect(tenantService.resolveBySlug("acme-pg")).resolves.toMatchObject({
      id: tenant.id
    });

    await expect(
      tenantService.createTenant({ name: "Dup", slug: "acme-pg" })
    ).rejects.toThrow(TenantAlreadyExistsError);
  });

  it("should list tenants ordered by createdAt desc and update tenant partially in PostgreSQL", async () => {
    const tenantRepo = new PrismaTenantRepository(connection.prisma);

    const first = await tenantRepo.create({
      name: "First PG",
      slug: "first-pg"
    });
    await new Promise((resolve) => setTimeout(resolve, 15));
    const second = await tenantRepo.create({
      name: "Second PG",
      slug: "second-pg"
    });

    const listed = await tenantRepo.findAll();
    expect(listed.map((t) => t.id)).toEqual([second.id, first.id]);

    const updated = await tenantRepo.update(first.id, {
      name: "First PG Updated",
      status: "inactive"
    });
    expect(updated).toMatchObject({
      id: first.id,
      name: "First PG Updated",
      slug: "first-pg",
      status: "inactive"
    });

    const missing = await tenantRepo.update("00000000-0000-4000-8000-000000000000", {
      name: "Non Existent"
    });
    expect(missing).toBeNull();
  });

  it("should create, query and update agents preserving allowedTools", async () => {
    const tenant = await tenantService.createTenant({
      name: "Acme PG",
      slug: "acme-pg"
    });

    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "PG Bot",
      instructions: "Help.",
      model: "gpt-4o-mini",
      allowedTools: ["get_current_time"]
    });

    expect(agent.allowedTools).toEqual(["get_current_time"]);

    const updated = await agentService.updateAgent(tenant.id, agent.id, {
      name: "PG Bot v2",
      allowedTools: []
    });

    expect(updated.name).toBe("PG Bot v2");
    expect(updated.allowedTools).toEqual([]);
  });

  it("should create conversations and messages in chronological order, close conversations, and isolate tenants", async () => {
    const tenantA = await tenantService.createTenant({
      name: "Tenant A",
      slug: "tenant-a"
    });
    const tenantB = await tenantService.createTenant({
      name: "Tenant B",
      slug: "tenant-b"
    });

    const agentA = await agentService.createAgent({
      tenantId: tenantA.id,
      name: "Agent A",
      instructions: "Help A.",
      model: "gpt-4o-mini"
    });

    const convA = await conversationService.createConversation({
      tenantId: tenantA.id,
      agentId: agentA.id,
      channel: "web"
    });

    const m1 = await conversationService.addMessage({
      tenantId: tenantA.id,
      conversationId: convA.id,
      role: "user",
      content: "Olá"
    });
    const m2 = await conversationService.addMessage({
      tenantId: tenantA.id,
      conversationId: convA.id,
      role: "assistant",
      content: "Oi!"
    });

    const messages = await conversationService.getMessages(tenantA.id, convA.id);
    expect(messages.map((m) => m.id)).toEqual([m1.id, m2.id]);

    // Isolamento entre tenants
    await expect(
      conversationService.getMessages(tenantB.id, convA.id)
    ).rejects.toThrow(ConversationNotFoundError);

    // Integridade relacional no banco (impedir conversa de Tenant B apontando para Agent A)
    await expect(
      connection.prisma.conversation.create({
        data: {
          tenantId: tenantB.id,
          agentId: agentA.id,
          channel: "web"
        }
      })
    ).rejects.toThrow();

    const closed = await conversationService.closeConversation(tenantA.id, convA.id);
    expect(closed.status).toBe("closed");
  });

  it("should enforce persistent atomic tenant quota, IP rate limit, hashed visitor sessions, and Postgres advisory locks", async () => {
    const tenantA = await tenantService.createTenant({
      name: "Quota Tenant A",
      slug: "quota-tenant-a"
    });
    const agentA = await agentService.createAgent({
      tenantId: tenantA.id,
      name: "Agent A",
      instructions: "Help A.",
      model: "gpt-4o-mini"
    });
    const convA = await conversationService.createConversation({
      tenantId: tenantA.id,
      agentId: agentA.id,
      channel: "web"
    });

    // 1. Tenant quota persistida no PostgreSQL (sobrevive a nova instância e chamadas simultâneas)
    const quotaLimiter1 = new PrismaTenantQuotaLimiter(connection.prisma, {
      maxRequests: 2,
      windowSeconds: 3600
    });
    await Promise.all([
      quotaLimiter1.consume(tenantA.id),
      quotaLimiter1.consume(tenantA.id)
    ]);

    const quotaLimiter2 = new PrismaTenantQuotaLimiter(connection.prisma, {
      maxRequests: 2,
      windowSeconds: 3600
    });
    await expect(quotaLimiter2.consume(tenantA.id)).rejects.toThrow(
      TenantConsumptionLimitError
    );

    // 2. IP rate limiter no PostgreSQL
    const ipLimiter = new PrismaIpRateLimiter(connection.prisma, {
      maxRequests: 1,
      windowSeconds: 60
    });
    expect((await ipLimiter.consume("10.0.0.1")).allowed).toBe(true);
    expect((await ipLimiter.consume("10.0.0.1")).allowed).toBe(false);

    // 3. Sessão de visitante armazenada apenas como hash no PostgreSQL
    const sessionRepo = new PrismaConversationSessionRepository(connection.prisma);
    const sessionService = new ConversationSessionService(sessionRepo);
    const createdSession = await sessionService.createSession(tenantA.id, convA.id);

    const dbSession = await connection.prisma.conversationSession.findFirst({
      where: { conversationId: convA.id }
    });
    expect(dbSession).not.toBeNull();
    expect(dbSession?.tokenHash).not.toBe(createdSession.sessionToken);
    await expect(
      sessionService.validateSession(tenantA.id, convA.id, createdSession.sessionToken)
    ).resolves.toBeUndefined();

    // 4. Advisory lock no PostgreSQL entre conexões do Pool
    const lockManager = new PostgresConversationLockManager(connection.pool);
    const release = await lockManager.acquire(convA.id);
    await expect(lockManager.acquire(convA.id)).rejects.toThrow(ConversationBusyError);
    await release();
    const releaseAgain = await lockManager.acquire(convA.id);
    await releaseAgain();
  });

  it("should persist, search and delete knowledge documents and chunks in PostgreSQL", async () => {
    const knowledgeRepo = new PrismaKnowledgeRepository(connection.prisma);
    const tenantA = await tenantService.createTenant({
      name: "PG Knowledge A",
      slug: "pg-knowledge-a"
    });
    const tenantB = await tenantService.createTenant({
      name: "PG Knowledge B",
      slug: "pg-knowledge-b"
    });

    const docA = await knowledgeRepo.createDocumentWithChunks(
      tenantA.id,
      {
        title: "Preços",
        content: "Plano mensal custa R$ 199,00 com suporte prioritário."
      },
      ["Plano mensal custa R$ 199,00 com suporte prioritário."]
    );
    expect(docA.chunkCount).toBe(1);

    const listedA = await knowledgeRepo.listDocumentsByTenant(tenantA.id);
    expect(listedA.map((d) => d.id)).toEqual([docA.id]);

    const hitsA = await knowledgeRepo.searchRelevantChunks(
      tenantA.id,
      "Qual o valor do plano mensal?",
      4
    );
    expect(hitsA).toHaveLength(1);
    expect(hitsA[0].content).toContain("199,00");

    const hitsB = await knowledgeRepo.searchRelevantChunks(
      tenantB.id,
      "Qual o valor do plano mensal?",
      4
    );
    expect(hitsB).toEqual([]);

    expect(await knowledgeRepo.deleteDocument(tenantB.id, docA.id)).toBe(false);
    expect(await knowledgeRepo.deleteDocument(tenantA.id, docA.id)).toBe(true);
    await expect(knowledgeRepo.listDocumentsByTenant(tenantA.id)).resolves.toEqual([]);
  });

  it("should persist and upsert channel connections and find open visitor conversations in PostgreSQL", async () => {
    const channelRepo = new PrismaChannelRepository(connection.prisma);
    const convRepo = new PrismaConversationRepository(connection.prisma);
    const tenant = await tenantService.createTenant({
      name: "PG Channel Corp",
      slug: "pg-channel-corp"
    });
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "PG Channel Bot",
      instructions: "Help.",
      model: "gpt-4o-mini"
    });

    const created = await channelRepo.upsert(tenant.id, "whatsapp", {
      provider: "meta",
      status: "active",
      verifyToken: "vt-1",
      accessToken: "secret-1",
      externalAccountId: "phone-1"
    });
    expect(created.accessToken).toBe("secret-1");

    const updated = await channelRepo.upsert(tenant.id, "whatsapp", {
      provider: "evolution",
      status: "active",
      apiBaseUrl: "https://evo.example.com"
    });
    expect(updated.provider).toBe("evolution");
    expect(updated.accessToken).toBe("secret-1");

    const listed = await channelRepo.listByTenant(tenant.id);
    expect(listed).toHaveLength(1);

    const conv = await convRepo.create({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "whatsapp",
      visitorId: "5511999991234"
    });
    const foundOpen = await convRepo.findLatestOpenByVisitor(
      tenant.id,
      "whatsapp",
      "5511999991234"
    );
    expect(foundOpen?.id).toBe(conv.id);

    await convRepo.close(tenant.id, conv.id);
    const foundAfterClose = await convRepo.findLatestOpenByVisitor(
      tenant.id,
      "whatsapp",
      "5511999991234"
    );
    expect(foundAfterClose).toBeNull();
  });

  it("should persist LeadSummary, TenantCalendarIntegration and aiPaused/resumeAi in PostgreSQL", async () => {
    const leadRepo = new PrismaLeadRepository(connection.prisma);
    const calendarRepo = new PrismaCalendarRepository(connection.prisma);
    const convRepo = new PrismaConversationRepository(connection.prisma);

    const tenant = await tenantService.createTenant({
      name: "PG Stage 24",
      slug: "pg-stage-24"
    });
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "PG Bot 24",
      instructions: "Help.",
      model: "gpt-4o-mini"
    });
    const conv = await convRepo.create({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    // Handoff + resumeAi
    const handedOff = await convRepo.requestHandoff(
      tenant.id,
      conv.id,
      "Dúvida financeira",
      "Solicitou boleto parcelado."
    );
    expect(handedOff?.aiPaused).toBe(true);
    expect(handedOff?.handoffReason).toBe("Dúvida financeira");

    const resumed = await convRepo.resumeAiById(conv.id);
    expect(resumed?.aiPaused).toBe(false);

    // LeadSummary
    const lead = await leadRepo.create({
      tenantId: tenant.id,
      conversationId: conv.id,
      channel: "web",
      contactName: "Ana",
      contactInfo: "ana@example.com",
      interest: "Consultoria",
      qualificationLevel: "hot",
      summary: "Quer fechar esta semana."
    });
    const listedLeads = await leadRepo.listByTenant(tenant.id);
    expect(listedLeads.map((l) => l.id)).toEqual([lead.id]);

    // TenantCalendarIntegration
    const savedCal = await calendarRepo.saveTokens(tenant.id, {
      accessToken: "pg-acc",
      refreshToken: "pg-ref",
      tokenExpiresAt: new Date(Date.now() + 3600_000)
    });
    expect(savedCal.status).toBe("connected");
    expect(savedCal.refreshToken).toBe("pg-ref");

    const disconnectedCal = await calendarRepo.upsertConfig(tenant.id, {
      status: "disconnected"
    });
    expect(disconnectedCal.status).toBe("disconnected");
    expect(disconnectedCal.refreshToken).toBeNull();
  });

  it("should persist Tenant.allowedOrigins and TenantMercadoLivreIntegration in PostgreSQL", async () => {
    const meliRepo = new PrismaMercadoLivreRepository(connection.prisma);

    const tenant = await tenantService.createTenant({
      name: "PG Stage 25",
      slug: "pg-stage-25",
      allowedOrigins: ["https://loja.exemplo.com.br"]
    });
    expect(tenant.allowedOrigins).toEqual(["https://loja.exemplo.com.br"]);

    const updatedTenant = await tenantService.updateTenant(tenant.id, {
      allowedOrigins: ["https://loja.exemplo.com.br", "https://app.exemplo.com.br"]
    });
    expect(updatedTenant.allowedOrigins).toEqual([
      "https://loja.exemplo.com.br",
      "https://app.exemplo.com.br"
    ]);

    const savedMeli = await meliRepo.saveTokens(tenant.id, {
      sellerId: "12345678",
      sellerNickname: "LOJA_PG",
      accessToken: "pg-ml-access",
      refreshToken: "pg-ml-refresh",
      tokenExpiresAt: new Date(Date.now() + 3600_000)
    });
    expect(savedMeli.status).toBe("connected");
    expect(savedMeli.sellerId).toBe("12345678");

    const bySeller = await meliRepo.findActiveBySellerId("12345678");
    expect(bySeller?.tenantId).toBe(tenant.id);

    const disconnectedMeli = await meliRepo.upsertConfig(tenant.id, {
      status: "disconnected"
    });
    expect(disconnectedMeli.status).toBe("disconnected");
    expect(disconnectedMeli.accessToken).toBeNull();
    await expect(meliRepo.findActiveBySellerId("12345678")).resolves.toBeNull();
  });
});
