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

export interface GeminiProviderOptions {
  apiKey?: string | undefined;
  client?: GoogleGenAI;
  temperature?: number | undefined;
}

const DEFAULT_GEMINI_TEMPERATURE = 0.2;

export class GeminiProvider implements AIProvider {
  readonly name = "gemini" as const;
  private readonly client: GoogleGenAI | null;
  private readonly temperature: number;

  constructor(options: GeminiProviderOptions = {}) {
    this.temperature = options.temperature ?? DEFAULT_GEMINI_TEMPERATURE;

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

    try {
      const response = await this.client.models.generateContent({
        model: request.model,
        contents,
        config: {
          systemInstruction: request.instructions,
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
        model: request.model,
        outputText: response.text ?? "",
        toolCalls,
        ...(usage ? { usage } : {})
      };
    } catch (error) {
      throw this.mapError(error);
    }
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

    if (
      error instanceof Error &&
      (error.name === "TypeError" ||
        error.message.toLowerCase().includes("fetch failed") ||
        error.message.toLowerCase().includes("network"))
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
