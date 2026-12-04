import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import { CalendarConnectTokenError } from "./calendar.errors.js";
import { tenantScheduleConfigSchema } from "./business-schedule.js";
import type { CalendarService } from "./calendar.service.js";

const tenantParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

const publicSlugParamsSchema = z.object({
  slug: z.string().trim().min(1, "Invalid tenant slug")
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

  app.post("/tenants/:tenantId/calendar/connect-link", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const link = await calendarService.createClientConnectLink(params.tenantId);
    return reply.status(200).send({ data: link });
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

  app.get("/tenants/:tenantId/calendar/schedule", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const schedule = await calendarService.getTenantScheduleConfig(params.tenantId);
    return reply.status(200).send({ data: schedule });
  });

  app.put("/tenants/:tenantId/calendar/schedule", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const body = validateSchema(tenantScheduleConfigSchema, request.body);
    const updated = await calendarService.updateTenantScheduleConfig(
      params.tenantId,
      body
    );
    return reply.status(200).send({ data: updated });
  });
}

function extractConnectToken(request: FastifyRequest): string {
  const headerToken = request.headers["x-connect-token"];
  if (typeof headerToken === "string" && headerToken.trim().length > 0) {
    return headerToken.trim();
  }

  const query = (request.query ?? {}) as Record<string, unknown>;
  if (typeof query.token === "string" && query.token.trim().length > 0) {
    return query.token.trim();
  }

  const body = (request.body ?? {}) as Record<string, unknown>;
  if (typeof body.token === "string" && body.token.trim().length > 0) {
    return body.token.trim();
  }

  throw new CalendarConnectTokenError("Missing calendar connect token");
}

export function registerPublicCalendarConnectRoutes(
  app: FastifyInstance,
  calendarService: CalendarService
): void {
  app.get("/calendar-connect/:slug", async (request, reply) => {
    const params = validateSchema(
      publicSlugParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const token = extractConnectToken(request);
    const status = await calendarService.getPublicCalendarConnectStatus(
      params.slug,
      token
    );
    return reply.status(200).send({ data: status });
  });

  app.post("/calendar-connect/:slug/oauth-url", async (request, reply) => {
    const params = validateSchema(
      publicSlugParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const token = extractConnectToken(request);
    const url = await calendarService.getPublicOAuthConnectUrl(params.slug, token);
    return reply.status(200).send({ data: { url } });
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
    const oauthError = typeof query.error === "string" ? query.error : undefined;

    if (!state || (!code && !oauthError)) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Missing OAuth code or state"
        }
      });
    }

    const result = await calendarService.handleOAuthCallback(code, state, oauthError);
    return reply.redirect(result.redirectUrl, 302);
  });
}
