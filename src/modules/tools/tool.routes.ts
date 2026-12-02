import type { FastifyInstance } from "fastify";
import type { ToolRegistry } from "./tool.registry.js";

export function registerToolAdminRoutes(
  app: FastifyInstance,
  toolRegistry: ToolRegistry
): void {
  app.get("/tools", async (_request, reply) => {
    const catalog = toolRegistry.listCatalog();
    return reply.status(200).send({ data: catalog });
  });
}
