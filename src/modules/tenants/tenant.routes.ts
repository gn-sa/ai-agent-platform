import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { TenantService } from "./tenant.service.js";

const tenantParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

const allowedOriginsSchema = z
  .array(z.string().trim().min(1).max(256))
  .max(50);

const createTenantBodySchema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    slug: z
      .string()
      .trim()
      .min(1, "Slug is required")
      .regex(/^[a-z0-9-]+$/, "Slug must contain only lowercase letters, numbers, and hyphens"),
    status: z.enum(["active", "inactive"]).optional(),
    allowedOrigins: allowedOriginsSchema.optional()
  })
  .strict();

const updateTenantBodySchema = z
  .object({
    name: z.string().trim().min(1, "Name cannot be empty").optional(),
    status: z.enum(["active", "inactive"]).optional(),
    allowedOrigins: allowedOriginsSchema.optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update"
  });

export function registerTenantAdminRoutes(
  app: FastifyInstance,
  tenantService: TenantService
): void {
  app.get("/tenants", async (_request, reply) => {
    const tenants = await tenantService.listTenants();
    return reply.status(200).send({ data: tenants });
  });

  app.post("/tenants", async (request, reply) => {
    const body = validateSchema(createTenantBodySchema, request.body);

    const tenant = await tenantService.createTenant({
      name: body.name,
      slug: body.slug,
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.allowedOrigins !== undefined
        ? { allowedOrigins: body.allowedOrigins }
        : {})
    });

    return reply.status(201).send({ data: tenant });
  });

  app.get("/tenants/:tenantId", async (request, reply) => {
    const params = validateSchema(tenantParamsSchema, request.params, "Invalid route parameters");
    const tenant = await tenantService.getById(params.tenantId);

    return reply.status(200).send({ data: tenant });
  });

  app.patch("/tenants/:tenantId", async (request, reply) => {
    const params = validateSchema(tenantParamsSchema, request.params, "Invalid route parameters");
    const body = validateSchema(updateTenantBodySchema, request.body);

    const updated = await tenantService.updateTenant(params.tenantId, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.allowedOrigins !== undefined
        ? { allowedOrigins: body.allowedOrigins }
        : {})
    });

    return reply.status(200).send({ data: updated });
  });
}
