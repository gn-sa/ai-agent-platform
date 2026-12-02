import { randomUUID } from "node:crypto";
import { AgentAlreadyExistsError } from "./agent.errors.js";
import type {
  Agent,
  AgentRepository,
  CreateAgentInput,
  UpdateAgentInput
} from "./agent.types.js";

export class InMemoryAgentRepository implements AgentRepository {
  private readonly agentsById = new Map<string, Agent>();

  async create(input: CreateAgentInput): Promise<Agent> {
    const id = input.id ?? randomUUID();

    if (this.agentsById.has(id)) {
      throw new AgentAlreadyExistsError("id", id);
    }

    const existingForTenant = await this.findByTenantId(input.tenantId);
    if (existingForTenant) {
      throw new AgentAlreadyExistsError("tenantId", input.tenantId);
    }

    const now = new Date();
    const agent: Agent = {
      id,
      tenantId: input.tenantId,
      name: input.name,
      instructions: input.instructions,
      model: input.model,
      allowedTools: [...(input.allowedTools ?? [])],
      status: input.status ?? "active",
      createdAt: now,
      updatedAt: now
    };

    this.agentsById.set(agent.id, agent);
    return agent;
  }

  async findById(tenantId: string, agentId: string): Promise<Agent | null> {
    const agent = this.agentsById.get(agentId);
    if (!agent || agent.tenantId !== tenantId) {
      return null;
    }

    return agent;
  }

  async findByTenantId(tenantId: string): Promise<Agent | null> {
    for (const agent of this.agentsById.values()) {
      if (agent.tenantId === tenantId) {
        return agent;
      }
    }

    return null;
  }

  async update(
    tenantId: string,
    agentId: string,
    input: UpdateAgentInput
  ): Promise<Agent | null> {
    const existing = await this.findById(tenantId, agentId);
    if (!existing) {
      return null;
    }

    const updated: Agent = {
      ...existing,
      name: input.name ?? existing.name,
      instructions: input.instructions ?? existing.instructions,
      model: input.model ?? existing.model,
      allowedTools: input.allowedTools ? [...input.allowedTools] : existing.allowedTools,
      status: input.status ?? existing.status,
      updatedAt: new Date()
    };

    this.agentsById.set(updated.id, updated);
    return updated;
  }
}
