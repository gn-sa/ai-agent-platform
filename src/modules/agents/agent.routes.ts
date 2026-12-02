import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { AgentService } from "./agent.service.js";

const MAX_NAME_LENGTH = 120;
const MAX_INSTRUCTIONS_LENGTH = 16000;
const MAX_MODEL_LENGTH = 120;
const MAX_TOOL_NAME_LENGTH = 120;
const MAX_ALLOWED_TOOLS = 50;

const tenantParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

const agentParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format"),
  agentId: z.string().uuid("Invalid agentId format")
});

const allowedToolsSchema = z
  .array(z.string().trim().min(1).max(MAX_TOOL_NAME_LENGTH))
  .max(MAX_ALLOWED_TOOLS);

const createAgentBodySchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(MAX_NAME_LENGTH),
    instructions: z
      .string()
      .trim()
      .min(1, "Instructions are required")
      .max(MAX_INSTRUCTIONS_LENGTH),
    model: z.string().trim().min(1, "Model is required").max(MAX_MODEL_LENGTH),
    allowedTools: allowedToolsSchema.optional(),
    status: z.enum(["active", "inactive"]).optional()
  })
  .strict();

const updateAgentBodySchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_NAME_LENGTH).optional(),
    instructions: z.string().trim().min(1).max(MAX_INSTRUCTIONS_LENGTH).optional(),
    model: z.string().trim().min(1).max(MAX_MODEL_LENGTH).optional(),
    allowedTools: allowedToolsSchema.optional(),
    status: z.enum(["active", "inactive"]).optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update"
  });

export function registerAgentAdminRoutes(
  app: FastifyInstance,
  agentService: AgentService
): void {
  app.post("/tenants/:tenantId/agents", async (request, reply) => {
    const params = validateSchema(tenantParamsSchema, request.params, "Invalid route parameters");
    const body = validateSchema(createAgentBodySchema, request.body);

    const agent = await agentService.createAgent({
      tenantId: params.tenantId,
      name: body.name,
      instructions: body.instructions,
      model: body.model,
      ...(body.allowedTools !== undefined ? { allowedTools: body.allowedTools } : {}),
      ...(body.status !== undefined ? { status: body.status } : {})
    });

    return reply.status(201).send({ data: agent });
  });

  app.get("/tenants/:tenantId/agents", async (request, reply) => {
    const params = validateSchema(tenantParamsSchema, request.params, "Invalid route parameters");
    const agent = await agentService.getAgentByTenant(params.tenantId);

    return reply.status(200).send({ data: agent });
  });

  app.get("/tenants/:tenantId/agents/:agentId", async (request, reply) => {
    const params = validateSchema(agentParamsSchema, request.params, "Invalid route parameters");
    const agent = await agentService.getAgentById(params.tenantId, params.agentId);

    return reply.status(200).send({ data: agent });
  });

  app.patch("/tenants/:tenantId/agents/:agentId", async (request, reply) => {
    const params = validateSchema(agentParamsSchema, request.params, "Invalid route parameters");
    const body = validateSchema(updateAgentBodySchema, request.body);

    const updated = await agentService.updateAgent(params.tenantId, params.agentId, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.instructions !== undefined ? { instructions: body.instructions } : {}),
      ...(body.model !== undefined ? { model: body.model } : {}),
      ...(body.allowedTools !== undefined ? { allowedTools: body.allowedTools } : {}),
      ...(body.status !== undefined ? { status: body.status } : {})
    });

    return reply.status(200).send({ data: updated });
  });
}
