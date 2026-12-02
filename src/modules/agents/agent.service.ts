import type { TenantService } from "../tenants/tenant.service.js";
import type { ToolRegistry } from "../tools/tool.registry.js";
import {
  AgentInactiveError,
  AgentNotFoundError,
  InvalidAgentToolsError
} from "./agent.errors.js";
import type {
  Agent,
  AgentRepository,
  CreateAgentInput,
  UpdateAgentInput
} from "./agent.types.js";

export class AgentService {
  constructor(
    private readonly agentRepository: AgentRepository,
    private readonly tenantService: TenantService,
    private readonly toolRegistry?: ToolRegistry
  ) {}

  async createAgent(input: CreateAgentInput): Promise<Agent> {
    await this.tenantService.getById(input.tenantId);

    const validatedTools = this.validateAllowedTools(input.allowedTools);
    return this.agentRepository.create({
      ...input,
      ...(validatedTools !== undefined ? { allowedTools: validatedTools } : {})
    });
  }

  async getAgentById(trustedTenantId: string, agentId: string): Promise<Agent> {
    await this.tenantService.getById(trustedTenantId);

    const agent = await this.agentRepository.findById(trustedTenantId, agentId);
    if (!agent) {
      throw new AgentNotFoundError(agentId);
    }

    return agent;
  }

  async getAgentByTenant(trustedTenantId: string): Promise<Agent> {
    await this.tenantService.getById(trustedTenantId);

    const agent = await this.agentRepository.findByTenantId(trustedTenantId);
    if (!agent) {
      throw new AgentNotFoundError(trustedTenantId);
    }

    return agent;
  }

  async resolveActiveAgentForTenant(trustedTenantId: string): Promise<Agent> {
    await this.tenantService.resolveById(trustedTenantId);
    const agent = await this.getAgentByTenant(trustedTenantId);

    if (agent.status !== "active") {
      throw new AgentInactiveError(agent.id);
    }

    return agent;
  }

  async updateAgent(
    trustedTenantId: string,
    agentId: string,
    input: UpdateAgentInput
  ): Promise<Agent> {
    await this.tenantService.getById(trustedTenantId);

    const validatedTools = this.validateAllowedTools(input.allowedTools);
    const updated = await this.agentRepository.update(trustedTenantId, agentId, {
      ...input,
      ...(validatedTools !== undefined ? { allowedTools: validatedTools } : {})
    });
    if (!updated) {
      throw new AgentNotFoundError(agentId);
    }

    return updated;
  }

  private validateAllowedTools(allowedTools?: string[]): string[] | undefined {
    if (allowedTools === undefined) {
      return undefined;
    }

    const deduplicated = Array.from(new Set(allowedTools));

    if (this.toolRegistry) {
      const unknown = deduplicated.filter((name) => !this.toolRegistry!.has(name));
      if (unknown.length > 0) {
        throw new InvalidAgentToolsError(unknown);
      }
    }

    return deduplicated;
  }
}
