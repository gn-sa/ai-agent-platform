export class ToolAlreadyRegisteredError extends Error {
  constructor(toolName: string) {
    super(`Tool is already registered: ${toolName}`);
    this.name = "ToolAlreadyRegisteredError";
  }
}

export class ToolNotFoundError extends Error {
  constructor(toolName: string) {
    super(`Tool not found: ${toolName}`);
    this.name = "ToolNotFoundError";
  }
}

export class ToolValidationError extends Error {
  constructor(
    toolName: string,
    public readonly details: unknown
  ) {
    super(`Invalid arguments for tool "${toolName}"`);
    this.name = "ToolValidationError";
  }
}

export class ToolExecutionError extends Error {
  constructor(toolName: string, cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause);
    super(`Error executing tool "${toolName}": ${message}`, { cause });
    this.name = "ToolExecutionError";
  }
}

export class InvalidToolContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidToolContextError";
  }
}

export class ToolNotAuthorizedError extends Error {
  constructor(toolName: string, agentId: string) {
    super(`Tool "${toolName}" is not authorized for agent "${agentId}"`);
    this.name = "ToolNotAuthorizedError";
  }
}
