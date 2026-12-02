import OpenAI from "openai";
import type {
  FunctionTool,
  ResponseInputItem
} from "openai/resources/responses/responses.js";
import { AIProviderError } from "../ai.errors.js";
import type {
  AIConversationItem,
  AIGenerateRequest,
  AIGenerateResponse,
  AIProvider,
  AIToolCall,
  AIUsage
} from "../ai.types.js";

export interface OpenAIProviderOptions {
  apiKey?: string | undefined;
  client?: OpenAI;
}

export class OpenAIProvider implements AIProvider {
  readonly name = "openai" as const;
  private readonly client: OpenAI | null;

  constructor(options: OpenAIProviderOptions = {}) {
    if (options.client) {
      this.client = options.client;
    } else if (options.apiKey && options.apiKey.trim().length > 0) {
      this.client = new OpenAI({ apiKey: options.apiKey });
    } else {
      this.client = null;
    }
  }

  isAvailable(): boolean {
    return this.client !== null;
  }

  supportsModel(model: string): boolean {
    const normalized = model.trim().toLowerCase();
    return (
      normalized.startsWith("gpt-") ||
      normalized.startsWith("o1") ||
      normalized.startsWith("o3") ||
      normalized.startsWith("o4") ||
      normalized.startsWith("chatgpt-")
    );
  }

  async generate(request: AIGenerateRequest): Promise<AIGenerateResponse> {
    if (!this.client) {
      throw new AIProviderError(
        this.name,
        "AUTHENTICATION_ERROR",
        false,
        "OpenAI provider is not configured"
      );
    }

    const input = this.mapItemsToInput(request.items);
    const tools: FunctionTool[] | undefined = request.tools?.map((tool) => ({
      type: "function",
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
      strict: null
    }));

    try {
      const response = await this.client.responses.create({
        model: request.model,
        instructions: request.instructions,
        input,
        ...(tools && tools.length > 0 ? { tools } : {})
      });

      const toolCalls: AIToolCall[] = [];
      for (const item of response.output ?? []) {
        if (item.type === "function_call") {
          toolCalls.push({
            callId: item.call_id,
            name: item.name,
            rawArguments: item.arguments
          });
        }
      }

      const usage: AIUsage | undefined = response.usage
        ? {
            inputTokens: response.usage.input_tokens,
            outputTokens: response.usage.output_tokens,
            totalTokens: response.usage.total_tokens
          }
        : undefined;

      return {
        provider: this.name,
        model: response.model ?? request.model,
        outputText: response.output_text ?? "",
        toolCalls,
        ...(usage ? { usage } : {})
      };
    } catch (error) {
      throw this.mapError(error);
    }
  }

  private mapItemsToInput(items: AIConversationItem[]): ResponseInputItem[] {
    const input: ResponseInputItem[] = [];

    for (const item of items) {
      if (item.role === "user" || item.role === "assistant") {
        input.push({
          role: item.role,
          content: item.content
        });
        continue;
      }

      if (item.role === "assistant_tool_calls") {
        for (const call of item.toolCalls) {
          input.push({
            type: "function_call",
            call_id: call.callId,
            name: call.name,
            arguments: call.rawArguments
          });
        }
        continue;
      }

      input.push({
        type: "function_call_output",
        call_id: item.callId,
        output: item.output
      });
    }

    return input;
  }

  private mapError(error: unknown): AIProviderError {
    if (error instanceof AIProviderError) {
      return error;
    }

    const status =
      typeof error === "object" && error !== null && "status" in error
        ? (error as { status?: unknown }).status
        : undefined;
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? (error as { code?: unknown }).code
        : undefined;
    const message = error instanceof Error ? error.message : "OpenAI request failed";

    if (status === 401 || status === 403) {
      return new AIProviderError(
        this.name,
        "AUTHENTICATION_ERROR",
        false,
        "OpenAI authentication failed",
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
      if (code === "insufficient_quota") {
        return new AIProviderError(
          this.name,
          "QUOTA_EXCEEDED",
          true,
          "OpenAI quota exceeded",
          error
        );
      }

      return new AIProviderError(
        this.name,
        "RATE_LIMIT_ERROR",
        true,
        "OpenAI rate limit exceeded",
        error
      );
    }

    if (typeof status === "number" && status >= 500) {
      return new AIProviderError(
        this.name,
        "PROVIDER_UNAVAILABLE",
        true,
        "OpenAI service is unavailable",
        error
      );
    }

    if (
      error instanceof Error &&
      (error.name === "APIConnectionError" ||
        error.name === "APIConnectionTimeoutError")
    ) {
      return new AIProviderError(
        this.name,
        "PROVIDER_UNAVAILABLE",
        true,
        "OpenAI connection failed",
        error
      );
    }

    return new AIProviderError(this.name, "PROVIDER_ERROR", false, message, error);
  }
}
