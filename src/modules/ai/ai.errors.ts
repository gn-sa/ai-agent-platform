import type { AIProviderName } from "./ai.types.js";

export type AIErrorCode =
  | "AUTHENTICATION_ERROR"
  | "RATE_LIMIT_ERROR"
  | "QUOTA_EXCEEDED"
  | "PROVIDER_UNAVAILABLE"
  | "INVALID_REQUEST"
  | "PROVIDER_ERROR";

export class AIProviderError extends Error {
  constructor(
    public readonly provider: AIProviderName,
    public readonly code: AIErrorCode,
    public readonly recoverable: boolean,
    message: string,
    cause?: unknown
  ) {
    super(message, { cause });
    this.name = "AIProviderError";
  }
}

export class NoProviderAvailableError extends Error {
  constructor() {
    super("No available AI provider is configured");
    this.name = "NoProviderAvailableError";
  }
}

export class AllProvidersFailedError extends Error {
  constructor(public readonly errors: AIProviderError[]) {
    const summary = errors.map((e) => `${e.provider}: ${e.code}`).join("; ");
    super(`All AI providers failed (${summary})`);
    this.name = "AllProvidersFailedError";
  }
}

export class ToolCallLimitExceededError extends Error {
  constructor(limit: number) {
    super(`Maximum tool call limit (${limit}) exceeded for this interaction`);
    this.name = "ToolCallLimitExceededError";
  }
}

export class TenantConsumptionLimitError extends Error {
  constructor(tenantId: string, limit: number) {
    super(`Tenant "${tenantId}" exceeded consumption limit of ${limit} requests`);
    this.name = "TenantConsumptionLimitError";
  }
}
