import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { AgentService } from "./modules/agents/agent.service.js";
import { InMemoryAgentRepository } from "./modules/agents/in-memory-agent.repository.js";
import { ConversationService } from "./modules/conversations/conversation.service.js";
import { InMemoryConversationMessageRepository } from "./modules/conversations/in-memory-conversation-message.repository.js";
import { InMemoryConversationRepository } from "./modules/conversations/in-memory-conversation.repository.js";
import { InMemoryTenantRepository } from "./modules/tenants/in-memory-tenant.repository.js";
import { TenantService } from "./modules/tenants/tenant.service.js";

const TEST_ADMIN_API_KEY = "test-admin-api-key-123456";
const ADMIN_HEADERS = {
  "x-admin-api-key": TEST_ADMIN_API_KEY
};

function createIsolatedTestContext() {
  const tenantRepository = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepository);
  const agentRepository = new InMemoryAgentRepository();
  const agentService = new AgentService(agentRepository, tenantService);
  const conversationRepository = new InMemoryConversationRepository();
  const messageRepository = new InMemoryConversationMessageRepository();
  const conversationService = new ConversationService(
    conversationRepository,
    messageRepository,
    tenantService,
    agentService
  );

  const app = createApp({
    tenantService,
    agentService,
    conversationService,
    adminApiKey: TEST_ADMIN_API_KEY
  });

  return { app, tenantService, agentService, conversationService };
}

describe("Admin REST API", () => {
  it("should create and retrieve tenants, and reject invalid or duplicate slugs", async () => {
    const { app } = createIsolatedTestContext();

    try {
      const createRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: {
          name: "Acme Corp",
          slug: "acme-corp"
        }
      });

      expect(createRes.statusCode).toBe(201);
      const created = createRes.json().data;
      expect(created.name).toBe("Acme Corp");
      expect(created.slug).toBe("acme-corp");
      expect(created.status).toBe("active");

      const getRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${created.id}`
      });

      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().data.id).toBe(created.id);

      // Slug duplicado -> 409 CONFLICT
      const dupRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: {
          name: "Acme Duplicate",
          slug: "acme-corp"
        }
      });

      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.json().error.code).toBe("CONFLICT");

      // Dados inválidos -> 400 VALIDATION_ERROR
      const invalidRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: {
          name: "",
          slug: "INVALID SLUG!"
        }
      });

      expect(invalidRes.statusCode).toBe(400);
      expect(invalidRes.json().error.code).toBe("VALIDATION_ERROR");
    } finally {
      await app.close();
    }
  });

  it("should create, retrieve and update agents while preserving allowedTools and blocking tenantId in body", async () => {
    const { app } = createIsolatedTestContext();

    try {
      const tenantRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Tenant A", slug: "tenant-a" }
      });
      const tenantId = tenantRes.json().data.id as string;

      // Tentativa de enviar tenantId no corpo deve ser rejeitada
      const spoofRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/agents`,
        payload: {
          tenantId: randomUUID(),
          name: "Bot",
          instructions: "Help",
          model: "gpt-4o-mini"
        }
      });
      expect(spoofRes.statusCode).toBe(400);
      expect(spoofRes.json().error.code).toBe("VALIDATION_ERROR");

      const createAgentRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/agents`,
        payload: {
          name: "Support Bot",
          instructions: "Be helpful",
          model: "gpt-4o-mini",
          allowedTools: ["get_current_time"]
        }
      });

      expect(createAgentRes.statusCode).toBe(201);
      const agent = createAgentRes.json().data;
      expect(agent.tenantId).toBe(tenantId);
      expect(agent.allowedTools).toEqual(["get_current_time"]);

      const getAgentRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/agents`
      });
      expect(getAgentRes.statusCode).toBe(200);
      expect(getAgentRes.json().data.id).toBe(agent.id);

      // Atualizar apenas o nome deve preservar allowedTools
      const patchNameRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${agent.id}`,
        payload: {
          name: "Support Bot v2"
        }
      });
      expect(patchNameRes.statusCode).toBe(200);
      expect(patchNameRes.json().data.name).toBe("Support Bot v2");
      expect(patchNameRes.json().data.allowedTools).toEqual(["get_current_time"]);

      // Atualizar allowedTools explicitamente
      const patchToolsRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${agent.id}`,
        payload: {
          allowedTools: ["get_current_time", "search_kb"]
        }
      });
      expect(patchToolsRes.statusCode).toBe(200);
      expect(patchToolsRes.json().data.allowedTools).toEqual([
        "get_current_time",
        "search_kb"
      ]);

      // PATCH tentando alterar tenantId no corpo deve ser rejeitado
      const patchSpoofRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${agent.id}`,
        payload: {
          tenantId: randomUUID()
        }
      });
      expect(patchSpoofRes.statusCode).toBe(400);
      expect(patchSpoofRes.json().error.code).toBe("VALIDATION_ERROR");
    } finally {
      await app.close();
    }
  });

  it("should list, retrieve and close conversations for a tenant", async () => {
    const { app, conversationService } = createIsolatedTestContext();

    try {
      const tenantRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Tenant A", slug: "tenant-a" }
      });
      const tenantId = tenantRes.json().data.id as string;

      const agentRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/agents`,
        payload: {
          name: "Bot",
          instructions: "Help",
          model: "gpt-4o-mini"
        }
      });
      const agentId = agentRes.json().data.id as string;

      const conv = await conversationService.createConversation({
        tenantId,
        agentId,
        channel: "web"
      });

      const listRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/conversations`
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().data).toHaveLength(1);
      expect(listRes.json().data[0].id).toBe(conv.id);

      const getRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/conversations/${conv.id}`
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().data.status).toBe("open");

      const closeRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/conversations/${conv.id}/close`
      });
      expect(closeRes.statusCode).toBe(200);
      expect(closeRes.json().data.status).toBe("closed");
    } finally {
      await app.close();
    }
  });

  it("should return standardized errors for invalid IDs, missing resources, and cross-tenant access", async () => {
    const { app, conversationService } = createIsolatedTestContext();

    try {
      const tenantARes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Tenant A", slug: "tenant-a" }
      });
      const tenantAId = tenantARes.json().data.id as string;

      const tenantBRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Tenant B", slug: "tenant-b" }
      });
      const tenantBId = tenantBRes.json().data.id as string;

      const agentARes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantAId}/agents`,
        payload: {
          name: "Agent A",
          instructions: "Help A",
          model: "gpt-4o-mini"
        }
      });
      const agentAId = agentARes.json().data.id as string;

      const convA = await conversationService.createConversation({
        tenantId: tenantAId,
        agentId: agentAId,
        channel: "web"
      });

      // IDs inválidos -> 400
      const invalidTenantIdRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: "/api/admin/tenants/not-a-uuid"
      });
      expect(invalidTenantIdRes.statusCode).toBe(400);
      expect(invalidTenantIdRes.json().error.code).toBe("VALIDATION_ERROR");

      const invalidConvIdRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantAId}/conversations/invalid-id`
      });
      expect(invalidConvIdRes.statusCode).toBe(400);
      expect(invalidConvIdRes.json().error.code).toBe("VALIDATION_ERROR");

      // Recurso inexistente -> 404
      const missingTenantRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${randomUUID()}`
      });
      expect(missingTenantRes.statusCode).toBe(404);
      expect(missingTenantRes.json().error.code).toBe("NOT_FOUND");

      // Acesso cruzado entre tenants (Tenant B tentando atualizar Agent A) -> 404
      const crossAgentPatch = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${tenantBId}/agents/${agentAId}`,
        payload: { name: "Hijacked" }
      });
      expect(crossAgentPatch.statusCode).toBe(404);
      expect(crossAgentPatch.json().error.code).toBe("NOT_FOUND");

      // Acesso cruzado entre tenants (Tenant B tentando ler ou encerrar Conversa A) -> 404
      const crossConvGet = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantBId}/conversations/${convA.id}`
      });
      expect(crossConvGet.statusCode).toBe(404);
      expect(crossConvGet.json().error.code).toBe("NOT_FOUND");

      const crossConvClose = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantBId}/conversations/${convA.id}/close`
      });
      expect(crossConvClose.statusCode).toBe(404);
      expect(crossConvClose.json().error.code).toBe("NOT_FOUND");
    } finally {
      await app.close();
    }
  });

  it("should list and partially update tenants while rejecting slug updates, empty bodies and missing tenants", async () => {
    const { app } = createIsolatedTestContext();

    try {
      const t1Res = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Tenant One", slug: "tenant-one" }
      });
      const t2Res = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Tenant Two", slug: "tenant-two", status: "inactive" }
      });

      const t1 = t1Res.json().data;
      const t2 = t2Res.json().data;

      const listRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: "/api/admin/tenants"
      });
      expect(listRes.statusCode).toBe(200);
      const list = listRes.json().data as Array<{ id: string }>;
      expect(list).toHaveLength(2);
      expect(list.map((t) => t.id)).toContain(t1.id);
      expect(list.map((t) => t.id)).toContain(t2.id);

      // Atualização parcial de name preserva status
      const patchNameRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${t1.id}`,
        payload: { name: "Tenant One Updated" }
      });
      expect(patchNameRes.statusCode).toBe(200);
      expect(patchNameRes.json().data).toMatchObject({
        id: t1.id,
        name: "Tenant One Updated",
        slug: "tenant-one",
        status: "active"
      });

      // Atualização de status preserva name
      const patchStatusRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${t1.id}`,
        payload: { status: "inactive" }
      });
      expect(patchStatusRes.statusCode).toBe(200);
      expect(patchStatusRes.json().data).toMatchObject({
        id: t1.id,
        name: "Tenant One Updated",
        status: "inactive"
      });

      // Tentativa de alterar slug -> 400 VALIDATION_ERROR
      const slugPatchRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${t1.id}`,
        payload: { slug: "hacked-slug" }
      });
      expect(slugPatchRes.statusCode).toBe(400);
      expect(slugPatchRes.json().error.code).toBe("VALIDATION_ERROR");

      // Body vazio -> 400 VALIDATION_ERROR
      const emptyPatchRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${t1.id}`,
        payload: {}
      });
      expect(emptyPatchRes.statusCode).toBe(400);
      expect(emptyPatchRes.json().error.code).toBe("VALIDATION_ERROR");

      // UUID inválido -> 400 VALIDATION_ERROR
      const invalidIdPatchRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: "/api/admin/tenants/not-a-uuid",
        payload: { name: "Valid" }
      });
      expect(invalidIdPatchRes.statusCode).toBe(400);
      expect(invalidIdPatchRes.json().error.code).toBe("VALIDATION_ERROR");

      // Tenant inexistente -> 404 NOT_FOUND
      const missingPatchRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${randomUUID()}`,
        payload: { name: "Valid" }
      });
      expect(missingPatchRes.statusCode).toBe(404);
      expect(missingPatchRes.json().error.code).toBe("NOT_FOUND");
    } finally {
      await app.close();
    }
  });

  it("should list conversation messages in chronological order and enforce UUID validation and tenant isolation", async () => {
    const { app, conversationService } = createIsolatedTestContext();

    try {
      const tenantARes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Msg Tenant A", slug: "msg-tenant-a" }
      });
      const tenantBRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Msg Tenant B", slug: "msg-tenant-b" }
      });
      const tenantAId = tenantARes.json().data.id as string;
      const tenantBId = tenantBRes.json().data.id as string;

      const agentARes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantAId}/agents`,
        payload: {
          name: "Bot A",
          instructions: "Help.",
          model: "gpt-4o-mini"
        }
      });
      const agentAId = agentARes.json().data.id as string;

      const convA = await conversationService.createConversation({
        tenantId: tenantAId,
        agentId: agentAId,
        channel: "web"
      });
      const m1 = await conversationService.addMessage({
        tenantId: tenantAId,
        conversationId: convA.id,
        role: "user",
        content: "Olá"
      });
      const m2 = await conversationService.addMessage({
        tenantId: tenantAId,
        conversationId: convA.id,
        role: "assistant",
        content: "Oi, como posso ajudar?"
      });

      const messagesRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantAId}/conversations/${convA.id}/messages`
      });
      expect(messagesRes.statusCode).toBe(200);
      expect(messagesRes.json().data.map((m: { id: string }) => m.id)).toEqual([
        m1.id,
        m2.id
      ]);

      // UUID inválido -> 400
      const invalidUuidRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantAId}/conversations/not-a-uuid/messages`
      });
      expect(invalidUuidRes.statusCode).toBe(400);
      expect(invalidUuidRes.json().error.code).toBe("VALIDATION_ERROR");

      // Isolamento entre tenants -> 404
      const crossTenantRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantBId}/conversations/${convA.id}/messages`
      });
      expect(crossTenantRes.statusCode).toBe(404);
      expect(crossTenantRes.json().error.code).toBe("NOT_FOUND");
    } finally {
      await app.close();
    }
  });

  it("should expose model catalog via GET /api/admin/models reflecting provider availability", async () => {
    const app = createApp({
      adminApiKey: TEST_ADMIN_API_KEY,
      geminiApiKey: "fake-gemini-key"
    });

    try {
      const res = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: "/api/admin/models"
      });

      expect(res.statusCode).toBe(200);
      const models = res.json().data as Array<{
        id: string;
        provider: string;
        available: boolean;
      }>;
      expect(models).toEqual(
        expect.arrayContaining([
          { id: "gemini-2.5-flash", provider: "gemini", available: true },
          { id: "gemini-2.0-flash", provider: "gemini", available: true }
        ])
      );
      expect(models.every((m) => m.provider === "gemini")).toBe(true);
      expect(res.body).not.toContain("fake-gemini-key");
    } finally {
      await app.close();
    }
  });

  it("should allow admin management of inactive tenants and their agents while keeping public chat blocked with 403", async () => {
    const { app } = createIsolatedTestContext();

    try {
      const createTenantRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: {
          name: "Inactive Corp",
          slug: "inactive-corp",
          status: "inactive"
        }
      });
      expect(createTenantRes.statusCode).toBe(201);
      const tenantId = createTenantRes.json().data.id as string;

      const getTenantRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantId}`
      });
      expect(getTenantRes.statusCode).toBe(200);
      expect(getTenantRes.json().data.status).toBe("inactive");

      const createAgentRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/agents`,
        payload: {
          name: "Inactive Tenant Bot",
          instructions: "Help.",
          model: "gpt-4o-mini"
        }
      });
      expect(createAgentRes.statusCode).toBe(201);
      const agentId = createAgentRes.json().data.id as string;

      const getAgentRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/agents`
      });
      expect(getAgentRes.statusCode).toBe(200);
      expect(getAgentRes.json().data.id).toBe(agentId);

      const patchAgentRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}/agents/${agentId}`,
        payload: {
          name: "Inactive Tenant Bot v2"
        }
      });
      expect(patchAgentRes.statusCode).toBe(200);
      expect(patchAgentRes.json().data.name).toBe("Inactive Tenant Bot v2");

      // Chat público deve continuar bloqueando tenant inativo com 403
      const publicChatRes = await app.inject({
        method: "POST",
        url: "/api/chat/inactive-corp/messages",
        payload: { message: "Olá" }
      });
      expect(publicChatRes.statusCode).toBe(403);
      expect(publicChatRes.json().error.code).toBe("FORBIDDEN");
    } finally {
      await app.close();
    }
  });

  it("should manage tenant knowledge documents (POST 201, GET 200, DELETE 200, 404 isolation)", async () => {
    const { app } = createIsolatedTestContext();

    try {
      const tenantARes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Knowledge Tenant A", slug: "knowledge-tenant-a" }
      });
      const tenantBRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Knowledge Tenant B", slug: "knowledge-tenant-b" }
      });
      const tenantAId = tenantARes.json().data.id as string;
      const tenantBId = tenantBRes.json().data.id as string;

      const createDocRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantAId}/knowledge`,
        payload: {
          title: "FAQ Serviços",
          content: "Oferecemos atendimento personalizado com agendamento prévio."
        }
      });
      expect(createDocRes.statusCode).toBe(201);
      const createdDoc = createDocRes.json().data;
      expect(createdDoc.title).toBe("FAQ Serviços");
      expect(createdDoc.chunkCount).toBe(1);

      const listRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantAId}/knowledge`
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().data).toHaveLength(1);

      // Isolamento: Tenant B não pode remover documento do Tenant A -> 404
      const crossDeleteRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "DELETE",
        url: `/api/admin/tenants/${tenantBId}/knowledge/${createdDoc.id}`
      });
      expect(crossDeleteRes.statusCode).toBe(404);

      const deleteRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "DELETE",
        url: `/api/admin/tenants/${tenantAId}/knowledge/${createdDoc.id}`
      });
      expect(deleteRes.statusCode).toBe(200);
      expect(deleteRes.json().data).toEqual({ deleted: true, id: createdDoc.id });

      const listAfterDeleteRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantAId}/knowledge`
      });
      expect(listAfterDeleteRes.statusCode).toBe(200);
      expect(listAfterDeleteRes.json().data).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it("should configure tenant channels masking accessToken and verify/receive webhooks", async () => {
    const { app } = createIsolatedTestContext();

    try {
      const tenantRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Channel Corp", slug: "channel-corp" }
      });
      const tenantId = tenantRes.json().data.id as string;

      const putRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PUT",
        url: `/api/admin/tenants/${tenantId}/channels/whatsapp`,
        payload: {
          provider: "meta",
          status: "active",
          verifyToken: "verify-secret-1",
          accessToken: "meta-bearer-secret",
          externalAccountId: "123456789"
        }
      });
      expect(putRes.statusCode).toBe(200);
      expect(putRes.json().data.hasAccessToken).toBe(true);
      expect(putRes.body).not.toContain("meta-bearer-secret");

      // PUT sem reenviar accessToken deve preservar hasAccessToken: true
      const putKeepTokenRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PUT",
        url: `/api/admin/tenants/${tenantId}/channels/whatsapp`,
        payload: {
          provider: "meta",
          status: "active",
          verifyToken: "verify-secret-1",
          externalAccountId: "123456789"
        }
      });
      expect(putKeepTokenRes.statusCode).toBe(200);
      expect(putKeepTokenRes.json().data.hasAccessToken).toBe(true);

      const listRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/channels`
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().data).toHaveLength(1);
      expect(listRes.body).not.toContain("meta-bearer-secret");

      // Webhook GET challenge válido -> 200 text/plain
      const verifyOk = await app.inject({
        method: "GET",
        url: "/api/webhooks/whatsapp/channel-corp?hub.mode=subscribe&hub.verify_token=verify-secret-1&hub.challenge=999888"
      });
      expect(verifyOk.statusCode).toBe(200);
      expect(verifyOk.body).toBe("999888");

      // Webhook GET challenge inválido -> 403
      const verifyFail = await app.inject({
        method: "GET",
        url: "/api/webhooks/whatsapp/channel-corp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=999888"
      });
      expect(verifyFail.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it("should enforce tenant allowedOrigins on public chat routes (403 unauthorized, 200 authorized or empty)", async () => {
    const { app } = createIsolatedTestContext();

    try {
      const tenantRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: "/api/admin/tenants",
        payload: { name: "Origin Corp", slug: "origin-corp" }
      });
      const tenantId = tenantRes.json().data.id as string;

      await app.inject({
        headers: ADMIN_HEADERS,
        method: "POST",
        url: `/api/admin/tenants/${tenantId}/agents`,
        payload: {
          name: "Origin Bot",
          instructions: "Ajude.",
          model: "gpt-4o-mini"
        }
      });

      // Configurar allowedOrigins restrito
      const patchRes = await app.inject({
        headers: ADMIN_HEADERS,
        method: "PATCH",
        url: `/api/admin/tenants/${tenantId}`,
        payload: {
          allowedOrigins: ["https://minhaloja.com.br"]
        }
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().data.allowedOrigins).toEqual(["https://minhaloja.com.br"]);

      // Origem não autorizada -> 403
      const blockedRes = await app.inject({
        method: "POST",
        url: "/api/chat/origin-corp/messages",
        headers: { origin: "https://site-invasor.com" },
        payload: { message: "Oi" }
      });
      expect(blockedRes.statusCode).toBe(403);

      // Origem autorizada passa pela trava de origem (não retorna 403)
      const allowedRes = await app.inject({
        method: "POST",
        url: "/api/chat/origin-corp/messages",
        headers: { origin: "https://minhaloja.com.br" },
        payload: { message: "Oi" }
      });
      expect(allowedRes.statusCode).not.toBe(403);
    } finally {
      await app.close();
    }
  });
});
