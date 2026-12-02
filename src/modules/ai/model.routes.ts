import type { FastifyInstance } from "fastify";
import type { AIService } from "./ai.service.js";

export function registerModelAdminRoutes(
  app: FastifyInstance,
  aiService: AIService
): void {
  app.get("/models", async (_request, reply) => {
    const catalog = aiService.listModelCatalog();
    return reply.status(200).send({ data: catalog });
  });
}
