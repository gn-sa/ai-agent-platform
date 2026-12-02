import { z } from "zod";
import { ToolAlreadyRegisteredError } from "./tool.errors.js";
import type { ToolCatalogItem, ToolDefinition } from "./tool.types.js";

export class ToolRegistry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly tools = new Map<string, ToolDefinition<any, any>>();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register(tool: ToolDefinition<any, any>): void {
    if (this.tools.has(tool.name)) {
      throw new ToolAlreadyRegisteredError(tool.name);
    }

    this.tools.set(tool.name, tool);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(name: string): ToolDefinition<any, any> | null {
    return this.tools.get(name) ?? null;
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  list(): ToolDefinition<any, any>[] {
    return Array.from(this.tools.values());
  }

  listCatalog(): ToolCatalogItem[] {
    return Array.from(this.tools.values()).map((tool) => ({
      name: tool.name,
      description: tool.description,
      parametersSchema: z.toJSONSchema(tool.parametersSchema) as Record<string, unknown>
    }));
  }
}
