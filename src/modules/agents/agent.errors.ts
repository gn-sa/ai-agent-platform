export class AgentNotFoundError extends Error {
  constructor(identifier: string) {
    super(`Agent not found: ${identifier}`);
    this.name = "AgentNotFoundError";
  }
}

export class AgentInactiveError extends Error {
  constructor(agentId: string) {
    super(`Agent is inactive: ${agentId}`);
    this.name = "AgentInactiveError";
  }
}

export class AgentAlreadyExistsError extends Error {
  constructor(field: "id" | "tenantId", value: string) {
    super(`Agent with ${field} "${value}" already exists`);
    this.name = "AgentAlreadyExistsError";
  }
}

export class InvalidAgentToolsError extends Error {
  constructor(public readonly unknownTools: string[]) {
    super(`Unregistered tools are not allowed: ${unknownTools.join(", ")}`);
    this.name = "InvalidAgentToolsError";
  }
}
