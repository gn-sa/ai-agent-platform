export type AIProviderName = "openai" | "gemini" | "groq" | (string & {});

export interface AIToolCall {
  callId: string;
  name: string;
  rawArguments: string;
  thoughtSignature?: string;
}

export type AIConversationItem =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string }
  | { role: "assistant_tool_calls"; toolCalls: AIToolCall[] }
  | { role: "tool_result"; callId: string; name: string; output: string };

export interface AIToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AIGenerateRequest {
  model: string;
  instructions: string;
  items: AIConversationItem[];
  tools?: AIToolDefinition[];
}

export interface AIUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface AIGenerateResponse {
  provider: AIProviderName;
  model: string;
  outputText: string;
  toolCalls: AIToolCall[];
  usage?: AIUsage;
}

export interface AIProvider {
  readonly name: AIProviderName;
  isAvailable(): boolean;
  supportsModel?(model: string): boolean;
  generate(request: AIGenerateRequest): Promise<AIGenerateResponse>;
}

export interface AIModelCatalogItem {
  id: string;
  provider: AIProviderName;
  available: boolean;
}
