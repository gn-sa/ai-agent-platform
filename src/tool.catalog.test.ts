import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApp } from "./app.js";
import { getCurrentTimeTool } from "./modules/tools/examples/get-current-time.tool.js";
import { ToolRegistry } from "./modules/tools/tool.registry.js";
import { defineTool } from "./modules/tools/tool.types.js";

const TEST_ADMIN_KEY = "test-admin-key-tools-catalog";

describe("Stage 13 — Admin Tools Catalog API", () => {
  it("should list registered tools with name, description and JSON parametersSchema without exposing or calling execute", async () => {
    const toolRegistry = new ToolRegistry();
    const executeSpy = vi.fn().mockReturnValue({ ok: true });

    toolRegistry.register(getCurrentTimeTool);
    toolRegistry.register(
      defineTool({
        name: "custom_lookup",
        description: "Performs a custom lookup.",
        parametersSchema: z.object({
          query: z.string().min(1)
        }),
        execute: executeSpy
      })
    );

    const app = createApp({
      toolRegistry,
      adminApiKey: TEST_ADMIN_KEY
    });

    try {
      const response = await app.inject({
        method: "GET",
        url: "/api/admin/tools",
        headers: {
          "x-admin-api-key": TEST_ADMIN_KEY
        }
      });

      expect(response.statusCode).toBe(200);
      const body = response.json() as {
        data: Array<{
          name: string;
          description: string;
          parametersSchema: Record<string, unknown>;
          execute?: unknown;
        }>;
      };

      expect(body.data).toHaveLength(2);
      expect(body.data[0]).toEqual({
        name: "get_current_time",
        description: getCurrentTimeTool.description,
        parametersSchema: expect.objectContaining({
          type: "object",
          properties: expect.objectContaining({
            format: expect.objectContaining({
              enum: ["iso", "unix"]
            })
          })
        })
      });
      expect(body.data[1]).toEqual({
        name: "custom_lookup",
        description: "Performs a custom lookup.",
        parametersSchema: expect.objectContaining({
          type: "object",
          properties: expect.objectContaining({
            query: expect.objectContaining({ type: "string" })
          })
        })
      });

      // Nenhuma ferramenta deve conter a propriedade execute nem ser executada
      for (const item of body.data) {
        expect("execute" in item).toBe(false);
      }
      expect(executeSpy).not.toHaveBeenCalled();

      // O estado do registry permanece inalterado
      expect(toolRegistry.list().map((t) => t.name)).toEqual([
        "get_current_time",
        "custom_lookup"
      ]);
    } finally {
      await app.close();
    }
  });

  it("should reflect dynamically registered tools and return an empty array when catalog is empty", async () => {
    const emptyRegistry = new ToolRegistry();
    const app = createApp({
      toolRegistry: emptyRegistry,
      adminApiKey: TEST_ADMIN_KEY
    });

    try {
      const emptyRes = await app.inject({
        method: "GET",
        url: "/api/admin/tools",
        headers: { "x-admin-api-key": TEST_ADMIN_KEY }
      });

      expect(emptyRes.statusCode).toBe(200);
      expect(emptyRes.json()).toEqual({ data: [] });

      emptyRegistry.register(getCurrentTimeTool);

      const populatedRes = await app.inject({
        method: "GET",
        url: "/api/admin/tools",
        headers: { "x-admin-api-key": TEST_ADMIN_KEY }
      });

      expect(populatedRes.statusCode).toBe(200);
      expect(populatedRes.json().data).toHaveLength(1);
      expect(populatedRes.json().data[0].name).toBe("get_current_time");
    } finally {
      await app.close();
    }
  });

  it("should require valid ADMIN_API_KEY and return 401 when missing or invalid", async () => {
    const toolRegistry = new ToolRegistry();
    toolRegistry.register(getCurrentTimeTool);

    const app = createApp({
      toolRegistry,
      adminApiKey: TEST_ADMIN_KEY
    });

    try {
      const missingRes = await app.inject({
        method: "GET",
        url: "/api/admin/tools"
      });
      expect(missingRes.statusCode).toBe(401);
      expect(missingRes.json().error.code).toBe("UNAUTHORIZED");

      const invalidRes = await app.inject({
        method: "GET",
        url: "/api/admin/tools",
        headers: {
          "x-admin-api-key": "wrong-key"
        }
      });
      expect(invalidRes.statusCode).toBe(401);
      expect(invalidRes.json().error.code).toBe("UNAUTHORIZED");
    } finally {
      await app.close();
    }
  });
});
