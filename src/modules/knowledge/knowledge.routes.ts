import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { KnowledgeService } from "./knowledge.service.js";

const tenantParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

const documentParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format"),
  documentId: z.string().uuid("Invalid documentId format")
});

const createKnowledgeBodySchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(2, "Title must have at least 2 characters")
      .max(160, "Title must have at most 160 characters"),
    content: z
      .string()
      .trim()
      .min(10, "Content must have at least 10 characters")
      .max(50000, "Content must have at most 50000 characters"),
    status: z.enum(["active", "inactive"]).optional()
  })
  .strict();

export function registerKnowledgeAdminRoutes(
  app: FastifyInstance,
  knowledgeService: KnowledgeService
): void {
  app.get("/tenants/:tenantId/knowledge", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const documents = await knowledgeService.listDocuments(params.tenantId);

    return reply.status(200).send({ data: documents });
  });

  app.post("/tenants/:tenantId/knowledge", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const body = validateSchema(createKnowledgeBodySchema, request.body);

    const created = await knowledgeService.createDocument(params.tenantId, {
      title: body.title,
      content: body.content,
      ...(body.status !== undefined ? { status: body.status } : {})
    });

    return reply.status(201).send({ data: created });
  });

  app.delete("/tenants/:tenantId/knowledge/:documentId", async (request, reply) => {
    const params = validateSchema(
      documentParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    await knowledgeService.deleteDocument(params.tenantId, params.documentId);

    return reply.status(200).send({
      data: {
        deleted: true,
        id: params.documentId
      }
    });
  });
}
