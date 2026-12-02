import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { MercadoLivreService } from "./mercado-livre.service.js";

const tenantParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

const updateMercadoLivreBodySchema = z
  .object({
    status: z.enum(["connected", "disconnected"]).optional(),
    autoReplyQuestions: z.boolean().optional(),
    autoReplyMessages: z.boolean().optional()
  })
  .strict();

export function registerMercadoLivreAdminRoutes(
  app: FastifyInstance,
  mercadoLivreService: MercadoLivreService
): void {
  app.get("/tenants/:tenantId/mercadolivre", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const data = await mercadoLivreService.getTenantIntegration(params.tenantId);
    return reply.status(200).send({ data });
  });

  app.get("/tenants/:tenantId/mercadolivre/connect-url", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const url = await mercadoLivreService.getOAuthConnectUrl(params.tenantId);
    return reply.status(200).send({ data: { url } });
  });

  app.put("/tenants/:tenantId/mercadolivre", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const body = validateSchema(updateMercadoLivreBodySchema, request.body);
    const data = await mercadoLivreService.updateTenantIntegration(params.tenantId, body);
    return reply.status(200).send({ data });
  });
}

export function registerMercadoLivreWebhookRoutes(
  app: FastifyInstance,
  mercadoLivreService: MercadoLivreService
): void {
  app.get("/mercadolivre/oauth/callback", async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const code = typeof query.code === "string" ? query.code : "";
    const state = typeof query.state === "string" ? query.state : "";

    if (!code || !state) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Missing OAuth code or state"
        }
      });
    }

    const result = await mercadoLivreService.handleOAuthCallback(code, state);
    return reply.redirect(result.redirectUrl, 302);
  });

  app.post("/mercadolivre/notifications", async (request, reply) => {
    const body = (request.body ?? {}) as {
      user_id?: number | string;
      topic?: string;
      resource?: string;
    };

    try {
      await mercadoLivreService.handleNotification(body);
    } catch (error) {
      request.log.error(error, "Mercado Livre notification processing failed");
    }

    return reply.status(200).send({ received: true });
  });
}
