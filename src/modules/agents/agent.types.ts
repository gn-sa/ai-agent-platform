export type AgentStatus = "active" | "inactive";

export interface Agent {
  id: string;
  tenantId: string;
  name: string;
  instructions: string;
  model: string;
  allowedTools: string[];
  status: AgentStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAgentInput {
  id?: string;
  tenantId: string;
  name: string;
  instructions: string;
  model: string;
  allowedTools?: string[];
  status?: AgentStatus;
}

export interface UpdateAgentInput {
  name?: string;
  instructions?: string;
  model?: string;
  allowedTools?: string[];
  status?: AgentStatus;
}

export interface AgentRepository {
  create(input: CreateAgentInput): Promise<Agent>;
  findById(tenantId: string, agentId: string): Promise<Agent | null>;
  findByTenantId(tenantId: string): Promise<Agent | null>;
  update(tenantId: string, agentId: string, input: UpdateAgentInput): Promise<Agent | null>;
}
