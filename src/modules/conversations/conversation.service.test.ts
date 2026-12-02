import { describe, expect, it } from "vitest";
import { AgentInactiveError, AgentNotFoundError } from "../agents/agent.errors.js";
import { AgentService } from "../agents/agent.service.js";
import { InMemoryAgentRepository } from "../agents/in-memory-agent.repository.js";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantInactiveError, TenantNotFoundError } from "../tenants/tenant.errors.js";
import { TenantService } from "../tenants/tenant.service.js";
import {
  ConversationClosedError,
  ConversationNotFoundError
} from "./conversation.errors.js";
import { ConversationService } from "./conversation.service.js";
import { InMemoryConversationMessageRepository } from "./in-memory-conversation-message.repository.js";
import { InMemoryConversationRepository } from "./in-memory-conversation.repository.js";

function createTestServices() {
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

  return { tenantService, agentService, conversationService };
}

describe("Conversations module", () => {
  it("should create, retrieve, list and close conversations for a tenant", async () => {
    const { tenantService, agentService, conversationService } = createTestServices();

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Support Bot",
      instructions: "Help the user.",
      model: "gpt-4o-mini"
    });

    const conv1 = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    const conv2 = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "whatsapp"
    });

    expect(conv1.status).toBe("open");
    expect(conv1.tenantId).toBe(tenant.id);
    expect(conv1.agentId).toBe(agent.id);
    expect(conv1.channel).toBe("web");

    await expect(
      conversationService.getConversationById(tenant.id, conv1.id)
    ).resolves.toEqual(conv1);

    const list = await conversationService.listConversationsByTenant(tenant.id);
    expect(list).toHaveLength(2);
    expect(list.map((c) => c.id)).toEqual([conv1.id, conv2.id]);

    const closed = await conversationService.closeConversation(tenant.id, conv1.id);
    expect(closed.status).toBe("closed");
  });

  it("should validate tenant and agent when creating a conversation", async () => {
    const { tenantService, agentService, conversationService } = createTestServices();

    await expect(
      conversationService.createConversation({
        tenantId: "missing-tenant",
        agentId: "agent-1",
        channel: "web"
      })
    ).rejects.toThrow(TenantNotFoundError);

    const inactiveTenant = await tenantService.createTenant({
      id: "tenant-inactive",
      name: "Inactive",
      slug: "inactive",
      status: "inactive"
    });

    await expect(
      conversationService.createConversation({
        tenantId: inactiveTenant.id,
        agentId: "agent-1",
        channel: "web"
      })
    ).rejects.toThrow(TenantInactiveError);

    const tenantA = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const tenantB = await tenantService.createTenant({
      id: "tenant-b",
      name: "Tenant B",
      slug: "tenant-b"
    });

    const agentA = await agentService.createAgent({
      tenantId: tenantA.id,
      name: "Agent A",
      instructions: "Help A.",
      model: "gpt-4o-mini"
    });

    await expect(
      conversationService.createConversation({
        tenantId: tenantB.id,
        agentId: agentA.id,
        channel: "web"
      })
    ).rejects.toThrow(AgentNotFoundError);

    await agentService.updateAgent(tenantA.id, agentA.id, { status: "inactive" });

    await expect(
      conversationService.createConversation({
        tenantId: tenantA.id,
        agentId: agentA.id,
        channel: "web"
      })
    ).rejects.toThrow(AgentInactiveError);
  });

  it("should add messages and return them in chronological order", async () => {
    const { tenantService, agentService, conversationService } = createTestServices();

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Support Bot",
      instructions: "Help the user.",
      model: "gpt-4o-mini"
    });

    const conversation = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    const msg1 = await conversationService.addMessage({
      tenantId: tenant.id,
      conversationId: conversation.id,
      role: "user",
      content: "Oi, preciso de ajuda"
    });

    const msg2 = await conversationService.addMessage({
      tenantId: tenant.id,
      conversationId: conversation.id,
      role: "assistant",
      content: "Claro! Como posso ajudar?"
    });

    const messages = await conversationService.getMessages(tenant.id, conversation.id);
    expect(messages).toEqual([msg1, msg2]);
  });

  it("should not allow adding messages to a closed conversation", async () => {
    const { tenantService, agentService, conversationService } = createTestServices();

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Support Bot",
      instructions: "Help the user.",
      model: "gpt-4o-mini"
    });

    const conversation = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    await conversationService.closeConversation(tenant.id, conversation.id);

    await expect(
      conversationService.addMessage({
        tenantId: tenant.id,
        conversationId: conversation.id,
        role: "user",
        content: "Ainda está aberto?"
      })
    ).rejects.toThrow(ConversationClosedError);
  });

  it("should isolate conversations and messages between tenants", async () => {
    const { tenantService, agentService, conversationService } = createTestServices();

    const tenantA = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const tenantB = await tenantService.createTenant({
      id: "tenant-b",
      name: "Tenant B",
      slug: "tenant-b"
    });

    const agentA = await agentService.createAgent({
      tenantId: tenantA.id,
      name: "Agent A",
      instructions: "Help A.",
      model: "gpt-4o-mini"
    });

    const conversationA = await conversationService.createConversation({
      tenantId: tenantA.id,
      agentId: agentA.id,
      channel: "web"
    });

    await conversationService.addMessage({
      tenantId: tenantA.id,
      conversationId: conversationA.id,
      role: "user",
      content: "Mensagem privada do Tenant A"
    });

    await expect(
      conversationService.getConversationById(tenantB.id, conversationA.id)
    ).rejects.toThrow(ConversationNotFoundError);

    await expect(
      conversationService.listConversationsByTenant(tenantB.id)
    ).resolves.toEqual([]);

    await expect(
      conversationService.closeConversation(tenantB.id, conversationA.id)
    ).rejects.toThrow(ConversationNotFoundError);

    await expect(
      conversationService.addMessage({
        tenantId: tenantB.id,
        conversationId: conversationA.id,
        role: "user",
        content: "Tentativa indevida"
      })
    ).rejects.toThrow(ConversationNotFoundError);

    await expect(
      conversationService.getMessages(tenantB.id, conversationA.id)
    ).rejects.toThrow(ConversationNotFoundError);
  });

  it("should allow reading and closing conversations of an inactive tenant while blocking createConversation", async () => {
    const { tenantService, agentService, conversationService } = createTestServices();

    const tenant = await tenantService.createTenant({
      id: "tenant-to-deactivate",
      name: "Deactivated Corp",
      slug: "deactivated-corp",
      status: "active"
    });
    const agent = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Bot",
      instructions: "Help.",
      model: "gpt-4o-mini"
    });

    const conv = await conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });
    await conversationService.addMessage({
      tenantId: tenant.id,
      conversationId: conv.id,
      role: "user",
      content: "Olá"
    });

    await tenantService.updateTenant(tenant.id, { status: "inactive" });

    // Leitura e encerramento administrativos continuam funcionando para tenant inativo
    const listed = await conversationService.listConversationsByTenant(tenant.id);
    expect(listed.map((c) => c.id)).toEqual([conv.id]);

    const messages = await conversationService.getMessages(tenant.id, conv.id);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe("Olá");

    const closed = await conversationService.closeConversation(tenant.id, conv.id);
    expect(closed.status).toBe("closed");

    // Criação de nova conversa continua bloqueada para tenant inativo
    await expect(
      conversationService.createConversation({
        tenantId: tenant.id,
        agentId: agent.id,
        channel: "web"
      })
    ).rejects.toThrow(TenantInactiveError);
  });
});
