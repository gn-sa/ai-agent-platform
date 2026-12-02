import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { ConversationService } from "./conversation.service.js";

const tenantParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

const conversationParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format"),
  conversationId: z.string().uuid("Invalid conversationId format")
});

const resumeAiParamsSchema = z.object({
  conversationId: z.string().uuid("Invalid conversationId format")
});

export function registerConversationAdminRoutes(
  app: FastifyInstance,
  conversationService: ConversationService
): void {
  app.get("/tenants/:tenantId/conversations", async (request, reply) => {
    const params = validateSchema(tenantParamsSchema, request.params, "Invalid route parameters");
    const conversations = await conversationService.listConversationsByTenant(params.tenantId);

    return reply.status(200).send({ data: conversations });
  });

  app.get("/tenants/:tenantId/conversations/:conversationId", async (request, reply) => {
    const params = validateSchema(
      conversationParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const conversation = await conversationService.getConversationById(
      params.tenantId,
      params.conversationId
    );

    return reply.status(200).send({ data: conversation });
  });

  app.get(
    "/tenants/:tenantId/conversations/:conversationId/messages",
    async (request, reply) => {
      const params = validateSchema(
        conversationParamsSchema,
        request.params,
        "Invalid route parameters"
      );
      const messages = await conversationService.getMessages(
        params.tenantId,
        params.conversationId
      );

      return reply.status(200).send({ data: messages });
    }
  );

  app.post("/tenants/:tenantId/conversations/:conversationId/close", async (request, reply) => {
    const params = validateSchema(
      conversationParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const closed = await conversationService.closeConversation(
      params.tenantId,
      params.conversationId
    );

    return reply.status(200).send({ data: closed });
  });

  app.post("/conversations/:conversationId/resume-ai", async (request, reply) => {
    const params = validateSchema(
      resumeAiParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const resumed = await conversationService.resumeAi(params.conversationId);

    return reply.status(200).send({ data: resumed });
  });
}
