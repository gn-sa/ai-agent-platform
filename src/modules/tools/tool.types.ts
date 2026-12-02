import type { z } from "zod";

export interface ToolExecutionContext {
  readonly tenantId: string;
  readonly agentId: string;
  readonly conversationId: string;
  readonly channel?: string;
}

export interface ToolDefinition<
  TInput extends z.ZodTypeAny = z.ZodTypeAny,
  TOutput = unknown
> {
  name: string;
  description: string;
  parametersSchema: TInput;
  execute(
    args: z.infer<TInput>,
    context: ToolExecutionContext
  ): Promise<TOutput> | TOutput;
}

export interface ToolCatalogItem {
  name: string;
  description: string;
  parametersSchema: Record<string, unknown>;
}

export function defineTool<TInput extends z.ZodTypeAny, TOutput>(
  tool: ToolDefinition<TInput, TOutput>
): ToolDefinition<TInput, TOutput> {
  return tool;
}
