import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { LeadService } from "./lead.service.js";

const tenantParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

export function registerLeadAdminRoutes(
  app: FastifyInstance,
  leadService: LeadService
): void {
  app.get("/tenants/:tenantId/leads", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const leads = await leadService.listLeadsByTenant(params.tenantId);
    return reply.status(200).send({ data: leads });
  });
}
