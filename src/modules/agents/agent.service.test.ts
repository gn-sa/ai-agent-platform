import { describe, expect, it } from "vitest";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantInactiveError, TenantNotFoundError } from "../tenants/tenant.errors.js";
import { TenantService } from "../tenants/tenant.service.js";
import {
  AgentAlreadyExistsError,
  AgentInactiveError,
  AgentNotFoundError
} from "./agent.errors.js";
import { AgentService } from "./agent.service.js";
import { InMemoryAgentRepository } from "./in-memory-agent.repository.js";

function createTestServices() {
  const tenantRepository = new InMemoryTenantRepository();
  const tenantService = new TenantService(tenantRepository);
  const agentRepository = new InMemoryAgentRepository();
  const agentService = new AgentService(agentRepository, tenantService);

  return { tenantService, agentService };
}

describe("Agents module", () => {
  it("should create and retrieve an agent for an active tenant", async () => {
    const { tenantService, agentService } = createTestServices();

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const created = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Support Assistant",
      instructions: "Help customers politely.",
      model: "gpt-4o-mini"
    });

    expect(created.id).toBeTruthy();
    expect(created.tenantId).toBe("tenant-a");
    expect(created.name).toBe("Support Assistant");
    expect(created.instructions).toBe("Help customers politely.");
    expect(created.model).toBe("gpt-4o-mini");
    expect(created.status).toBe("active");
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toBeInstanceOf(Date);

    await expect(agentService.getAgentById(tenant.id, created.id)).resolves.toEqual(created);
    await expect(agentService.getAgentByTenant(tenant.id)).resolves.toEqual(created);
    await expect(agentService.resolveActiveAgentForTenant(tenant.id)).resolves.toEqual(created);
  });

  it("should prevent creating an agent for a non-existent tenant, allow admin operations on inactive tenant, and block resolveActiveAgentForTenant", async () => {
    const { tenantService, agentService } = createTestServices();

    await expect(
      agentService.createAgent({
        tenantId: "missing-tenant",
        name: "Bot",
        instructions: "Hello",
        model: "gpt-4o-mini"
      })
    ).rejects.toThrow(TenantNotFoundError);

    const inactiveTenant = await tenantService.createTenant({
      id: "tenant-inactive",
      name: "Inactive Tenant",
      slug: "inactive-tenant",
      status: "inactive"
    });

    const created = await agentService.createAgent({
      tenantId: inactiveTenant.id,
      name: "Bot",
      instructions: "Hello",
      model: "gpt-4o-mini"
    });
    expect(created.tenantId).toBe(inactiveTenant.id);

    await expect(agentService.getAgentById(inactiveTenant.id, created.id)).resolves.toEqual(
      created
    );
    await expect(agentService.getAgentByTenant(inactiveTenant.id)).resolves.toEqual(
      created
    );

    const updated = await agentService.updateAgent(inactiveTenant.id, created.id, {
      name: "Bot Updated"
    });
    expect(updated.name).toBe("Bot Updated");

    await expect(
      agentService.resolveActiveAgentForTenant(inactiveTenant.id)
    ).rejects.toThrow(TenantInactiveError);
  });

  it("should prevent creating more than one agent for the same tenant", async () => {
    const { tenantService, agentService } = createTestServices();

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    await agentService.createAgent({
      tenantId: tenant.id,
      name: "Primary Bot",
      instructions: "First",
      model: "gpt-4o-mini"
    });

    await expect(
      agentService.createAgent({
        tenantId: tenant.id,
        name: "Secondary Bot",
        instructions: "Second",
        model: "gpt-4o-mini"
      })
    ).rejects.toThrow(AgentAlreadyExistsError);
  });

  it("should update agent configuration and reject inactive agents when resolving for use", async () => {
    const { tenantService, agentService } = createTestServices();

    const tenant = await tenantService.createTenant({
      id: "tenant-a",
      name: "Tenant A",
      slug: "tenant-a"
    });

    const created = await agentService.createAgent({
      tenantId: tenant.id,
      name: "Initial Bot",
      instructions: "Initial instructions",
      model: "gpt-4o-mini"
    });

    const updated = await agentService.updateAgent(tenant.id, created.id, {
      name: "Updated Bot",
      instructions: "Updated instructions",
      model: "gpt-4.1-mini",
      status: "inactive"
    });

    expect(updated.name).toBe("Updated Bot");
    expect(updated.instructions).toBe("Updated instructions");
    expect(updated.model).toBe("gpt-4.1-mini");
    expect(updated.status).toBe("inactive");
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());

    await expect(agentService.resolveActiveAgentForTenant(tenant.id)).rejects.toThrow(
      AgentInactiveError
    );
  });

  it("should isolate agents between different tenants", async () => {
    const { tenantService, agentService } = createTestServices();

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
      instructions: "Only for Tenant A",
      model: "gpt-4o-mini"
    });

    await expect(agentService.getAgentById(tenantB.id, agentA.id)).rejects.toThrow(
      AgentNotFoundError
    );

    await expect(agentService.getAgentByTenant(tenantB.id)).rejects.toThrow(
      AgentNotFoundError
    );

    await expect(
      agentService.updateAgent(tenantB.id, agentA.id, {
        name: "Hijacked Agent"
      })
    ).rejects.toThrow(AgentNotFoundError);

    const persistedAgentA = await agentService.getAgentById(tenantA.id, agentA.id);
    expect(persistedAgentA.name).toBe("Agent A");
  });
});
