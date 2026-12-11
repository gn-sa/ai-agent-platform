import { randomUUID } from "node:crypto";
import {
  GoogleGenAI,
  type Content,
  type FunctionDeclaration
} from "@google/genai";
import { AIProviderError } from "../ai.errors.js";
import type {
  AIConversationItem,
  AIGenerateRequest,
  AIGenerateResponse,
  AIProvider,
  AIToolCall,
  AIUsage
} from "../ai.types.js";

export interface GeminiProviderLogger {
  warn: (message: string, meta?: unknown) => void;
}

export interface GeminiProviderOptions {
  apiKey?: string | undefined;
  client?: GoogleGenAI;
  temperature?: number | undefined;
  fallbackModel?: string | undefined;
  retryDelaysMs?: readonly number[] | undefined;
  logger?: GeminiProviderLogger | undefined;
}

const DEFAULT_GEMINI_TEMPERATURE = 0.2;
const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-2.5-flash-lite";
const ALTERNATE_GEMINI_FALLBACK_MODEL = "gemini-2.0-flash";
const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [600, 1400];

const TRANSIENT_NETWORK_CODES = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT"
]);

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export class GeminiProvider implements AIProvider {
  readonly name = "gemini" as const;
  private readonly client: GoogleGenAI | null;
  private readonly temperature: number;
  private readonly explicitFallbackModel: string | undefined;
  private readonly hasExplicitFallbackOption: boolean;
  private readonly retryDelaysMs: readonly number[];
  private readonly logger: GeminiProviderLogger;

  constructor(options: GeminiProviderOptions = {}) {
    this.temperature = options.temperature ?? DEFAULT_GEMINI_TEMPERATURE;
    this.hasExplicitFallbackOption = options.fallbackModel !== undefined;
    this.explicitFallbackModel = options.fallbackModel?.trim() || undefined;
    this.retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
    this.logger = options.logger ?? console;

    if (options.client) {
      this.client = options.client;
    } else if (options.apiKey && options.apiKey.trim().length > 0) {
      this.client = new GoogleGenAI({ apiKey: options.apiKey.trim() });
    } else {
      this.client = null;
    }
  }

  isAvailable(): boolean {
    return this.client !== null;
  }

  supportsModel(model: string): boolean {
    const normalized = model.trim().toLowerCase();
    // Gemini 2.5 / 2.0 / 1.5 suportados; Gemini 3 excluído até suportar thought_signature.
    return (
      normalized.startsWith("gemini-2.5-") ||
      normalized.startsWith("gemini-2.0-") ||
      normalized.startsWith("gemini-1.5-")
    );
  }

  async generate(request: AIGenerateRequest): Promise<AIGenerateResponse> {
    if (!this.client) {
      throw new AIProviderError(
        this.name,
        "AUTHENTICATION_ERROR",
        false,
        "Gemini provider is not configured"
      );
    }

    const contents = this.mapItemsToContents(request.items);
    const functionDeclarations: FunctionDeclaration[] | undefined = request.tools?.map(
      (tool) => ({
        name: tool.name,
        description: tool.description,
        parametersJsonSchema: this.sanitizeJsonSchema(tool.parameters)
      })
    );

    let lastRecoverableError: AIProviderError | null = null;

    for (let attempt = 0; attempt <= this.retryDelaysMs.length; attempt += 1) {
      if (attempt > 0) {
        const delayMs = this.retryDelaysMs[attempt - 1] ?? 0;
        await sleep(delayMs);
      }

      try {
        return await this.generateWithModel(
          request.model,
          contents,
          request.instructions,
          functionDeclarations
        );
      } catch (error) {
        const mappedError = this.mapError(error);
        if (!mappedError.recoverable) {
          throw mappedError;
        }
        lastRecoverableError = mappedError;
      }
    }

    const fallbackModel = this.resolveFallbackModel(request.model);
    if (fallbackModel) {
      this.logger.warn(
        `[GeminiProvider] Primary model "${request.model}" unavailable after retries; falling back to "${fallbackModel}"`,
        {
          code: lastRecoverableError?.code,
          primaryModel: request.model,
          fallbackModel
        }
      );

      try {
        return await this.generateWithModel(
          fallbackModel,
          contents,
          request.instructions,
          functionDeclarations
        );
      } catch (fallbackError) {
        throw this.mapError(fallbackError);
      }
    }

    throw lastRecoverableError!;
  }

  private resolveFallbackModel(primaryModel: string): string | undefined {
    const normalizedPrimary = primaryModel.trim().toLowerCase();

    if (this.hasExplicitFallbackOption) {
      if (
        !this.explicitFallbackModel ||
        this.explicitFallbackModel.toLowerCase() === normalizedPrimary ||
        !this.supportsModel(this.explicitFallbackModel)
      ) {
        return undefined;
      }
      return this.explicitFallbackModel;
    }

    const candidate =
      normalizedPrimary === DEFAULT_GEMINI_FALLBACK_MODEL
        ? ALTERNATE_GEMINI_FALLBACK_MODEL
        : DEFAULT_GEMINI_FALLBACK_MODEL;

    return candidate.toLowerCase() !== normalizedPrimary && this.supportsModel(candidate)
      ? candidate
      : undefined;
  }

  private async generateWithModel(
    model: string,
    contents: Content[],
    instructions: string,
    functionDeclarations: FunctionDeclaration[] | undefined
  ): Promise<AIGenerateResponse> {
    const response = await this.client!.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: instructions,
        temperature: this.temperature,
        ...(functionDeclarations && functionDeclarations.length > 0
          ? { tools: [{ functionDeclarations }] }
          : {})
      }
    });

    const toolCalls = this.extractToolCalls(response);

    const usageMeta = response.usageMetadata;
    const usage: AIUsage | undefined = usageMeta
      ? {
          ...(usageMeta.promptTokenCount !== undefined
            ? { inputTokens: usageMeta.promptTokenCount }
            : {}),
          ...(usageMeta.candidatesTokenCount !== undefined
            ? { outputTokens: usageMeta.candidatesTokenCount }
            : {}),
          ...(usageMeta.totalTokenCount !== undefined
            ? { totalTokens: usageMeta.totalTokenCount }
            : {})
        }
      : undefined;

    return {
      provider: this.name,
      model,
      outputText: response.text ?? "",
      toolCalls,
      ...(usage ? { usage } : {})
    };
  }

  private mapItemsToContents(items: AIConversationItem[]): Content[] {
    const contents: Content[] = [];

    for (const item of items) {
      if (item.role === "user") {
        contents.push({
          role: "user",
          parts: [{ text: item.content }]
        });
        continue;
      }

      if (item.role === "assistant") {
        contents.push({
          role: "model",
          parts: [{ text: item.content }]
        });
        continue;
      }

      if (item.role === "assistant_tool_calls") {
        contents.push({
          role: "model",
          parts: item.toolCalls.map((call) => ({
            functionCall: {
              name: call.name,
              args: this.safeParseObject(call.rawArguments)
            },
            ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {})
          }))
        });
        continue;
      }

      contents.push({
        role: "user",
        parts: [
          {
            functionResponse: {
              name: item.name,
              response: this.normalizeToolResponse(item.output)
            }
          }
        ]
      });
    }

    return contents;
  }

  private extractToolCalls(response: {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          functionCall?: { id?: string; name?: string; args?: unknown };
          thoughtSignature?: string;
        }>;
      };
    }>;
    functionCalls?: Array<{ id?: string; name?: string; args?: unknown }>;
  }): AIToolCall[] {
    const candidateParts = response.candidates?.[0]?.content?.parts;
    if (Array.isArray(candidateParts) && candidateParts.length > 0) {
      const calls: AIToolCall[] = [];
      for (const part of candidateParts) {
        if (!part.functionCall) {
          continue;
        }
        const snakeSig = (part as Record<string, unknown>).thought_signature;
        const sig =
          typeof part.thoughtSignature === "string"
            ? part.thoughtSignature
            : typeof snakeSig === "string"
              ? snakeSig
              : undefined;

        calls.push({
          callId: part.functionCall.id ?? randomUUID(),
          name: part.functionCall.name ?? "",
          rawArguments: JSON.stringify(part.functionCall.args ?? {}),
          ...(sig && sig.length > 0 ? { thoughtSignature: sig } : {})
        });
      }

      if (calls.length > 0) {
        return calls;
      }
    }

    return (response.functionCalls ?? []).map((call) => ({
      callId: call.id ?? randomUUID(),
      name: call.name ?? "",
      rawArguments: JSON.stringify(call.args ?? {})
    }));
  }

  private sanitizeJsonSchema(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => this.sanitizeJsonSchema(item));
    }

    if (typeof value !== "object" || value === null) {
      return value;
    }

    const sanitized: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      if (key === "$schema" || key === "additionalProperties") {
        continue;
      }
      sanitized[key] = this.sanitizeJsonSchema(val);
    }

    return sanitized;
  }

  private safeParseObject(rawJson: string): Record<string, unknown> {
    try {
      const parsed: unknown = JSON.parse(rawJson || "{}");
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return { value: parsed };
    } catch {
      return {};
    }
  }

  private normalizeToolResponse(output: string): Record<string, unknown> {
    try {
      const parsed: unknown = JSON.parse(output);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return { result: parsed };
    } catch {
      return { result: output };
    }
  }

  private mapError(error: unknown): AIProviderError {
    if (error instanceof AIProviderError) {
      return error;
    }

    const status =
      typeof error === "object" && error !== null && "status" in error
        ? (error as { status?: unknown }).status
        : undefined;
    const message = error instanceof Error ? error.message : "Gemini request failed";

    if (status === 401 || status === 403) {
      return new AIProviderError(
        this.name,
        "AUTHENTICATION_ERROR",
        false,
        "Gemini authentication failed",
        error
      );
    }

    if (status === 400 || status === 404 || status === 422) {
      return new AIProviderError(
        this.name,
        "INVALID_REQUEST",
        false,
        message,
        error
      );
    }

    if (status === 429) {
      return new AIProviderError(
        this.name,
        "RATE_LIMIT_ERROR",
        true,
        "Gemini rate limit exceeded",
        error
      );
    }

    if (typeof status === "number" && status >= 500) {
      return new AIProviderError(
        this.name,
        "PROVIDER_UNAVAILABLE",
        true,
        "Gemini service is unavailable",
        error
      );
    }

    const errorCode =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code ?? "")
        : "";
    const lowerMessage = message.toLowerCase();

    if (
      (error instanceof Error &&
        (error.name === "TypeError" ||
          error.name === "TimeoutError" ||
          error.name === "AbortError")) ||
      TRANSIENT_NETWORK_CODES.has(errorCode) ||
      lowerMessage.includes("fetch failed") ||
      lowerMessage.includes("network") ||
      lowerMessage.includes("timeout") ||
      lowerMessage.includes("timed out") ||
      lowerMessage.includes("socket hang up")
    ) {
      return new AIProviderError(
        this.name,
        "PROVIDER_UNAVAILABLE",
        true,
        "Gemini connection failed",
        error
      );
    }

    return new AIProviderError(this.name, "PROVIDER_ERROR", false, message, error);
  }
}
