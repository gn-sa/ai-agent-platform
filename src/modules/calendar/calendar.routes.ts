import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { CalendarService } from "./calendar.service.js";

const tenantParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const updateCalendarBodySchema = z
  .object({
    status: z.enum(["connected", "disconnected"]).optional(),
    calendarId: z.string().trim().min(1).max(256).optional(),
    businessHoursStart: z.string().regex(timeRegex, "Use HH:MM format").optional(),
    businessHoursEnd: z.string().regex(timeRegex, "Use HH:MM format").optional(),
    slotDurationMinutes: z.coerce.number().int().min(10).max(240).optional(),
    timezone: z.string().trim().min(1).max(100).optional()
  })
  .strict();

export function registerCalendarAdminRoutes(
  app: FastifyInstance,
  calendarService: CalendarService
): void {
  app.get("/tenants/:tenantId/calendar", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const calendar = await calendarService.getTenantCalendar(params.tenantId);
    return reply.status(200).send({ data: calendar });
  });

  app.get("/tenants/:tenantId/calendar/connect-url", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const url = await calendarService.getOAuthConnectUrl(params.tenantId);
    return reply.status(200).send({ data: { url } });
  });

  app.put("/tenants/:tenantId/calendar", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const body = validateSchema(updateCalendarBodySchema, request.body);

    const updated = await calendarService.updateTenantCalendar(params.tenantId, body);
    return reply.status(200).send({ data: updated });
  });
}

export function registerGoogleOAuthWebhookRoutes(
  app: FastifyInstance,
  calendarService: CalendarService
): void {
  app.get("/google/oauth/callback", async (request, reply) => {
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

    const result = await calendarService.handleOAuthCallback(code, state);
    return reply.redirect(result.redirectUrl, 302);
  });
}
