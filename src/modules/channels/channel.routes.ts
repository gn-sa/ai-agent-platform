import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { ChannelService } from "./channel.service.js";
import type { ChannelType } from "./channel.types.js";

const tenantParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

const channelAdminParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format"),
  channel: z.enum(["whatsapp", "instagram", "telegram"])
});

const webhookParamsSchema = z.object({
  tenantSlug: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-z0-9-]+$/, "Invalid tenantSlug format")
});

const upsertChannelBodySchema = z
  .object({
    provider: z.enum(["meta", "evolution", "telegram"]),
    status: z.enum(["active", "inactive"]),
    verifyToken: z.string().trim().max(256).nullable().optional(),
    accessToken: z.string().trim().max(4096).nullable().optional(),
    externalAccountId: z.string().trim().max(256).nullable().optional(),
    apiBaseUrl: z.string().trim().max(512).nullable().optional()
  })
  .strict();

export function registerChannelAdminRoutes(
  app: FastifyInstance,
  channelService: ChannelService
): void {
  app.get("/tenants/:tenantId/channels", async (request, reply) => {
    const params = validateSchema(
      tenantParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const channels = await channelService.listTenantChannels(params.tenantId);

    return reply.status(200).send({ data: channels });
  });

  app.put("/tenants/:tenantId/channels/:channel", async (request, reply) => {
    const params = validateSchema(
      channelAdminParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const body = validateSchema(upsertChannelBodySchema, request.body);

    const saved = await channelService.upsertTenantChannel(
      params.tenantId,
      params.channel,
      {
        provider: body.provider,
        status: body.status,
        ...(body.verifyToken !== undefined ? { verifyToken: body.verifyToken } : {}),
        ...(body.accessToken !== undefined ? { accessToken: body.accessToken } : {}),
        ...(body.externalAccountId !== undefined
          ? { externalAccountId: body.externalAccountId }
          : {}),
        ...(body.apiBaseUrl !== undefined ? { apiBaseUrl: body.apiBaseUrl } : {})
      }
    );

    return reply.status(200).send({ data: saved });
  });
}

export function registerChannelWebhookRoutes(
  app: FastifyInstance,
  channelService: ChannelService
): void {
  const verificationChannels: ChannelType[] = ["whatsapp", "instagram"];

  for (const channel of verificationChannels) {
    app.get(`/${channel}/:tenantSlug`, async (request, reply) => {
      const params = validateSchema(
        webhookParamsSchema,
        request.params,
        "Invalid route parameters"
      );
      const query = (request.query ?? {}) as Record<string, unknown>;
      const mode = typeof query["hub.mode"] === "string" ? query["hub.mode"] : undefined;
      const verifyToken =
        typeof query["hub.verify_token"] === "string"
          ? query["hub.verify_token"]
          : undefined;
      const challenge =
        typeof query["hub.challenge"] === "string" ? query["hub.challenge"] : undefined;

      const acceptedChallenge = await channelService.verifyWebhookChallenge(
        params.tenantSlug,
        channel,
        mode,
        verifyToken,
        challenge
      );

      return reply.status(200).type("text/plain").send(acceptedChallenge);
    });
  }

  const inboundChannels: ChannelType[] = ["whatsapp", "instagram", "telegram"];
  for (const channel of inboundChannels) {
    app.post(`/${channel}/:tenantSlug`, async (request, reply) => {
      const params = validateSchema(
        webhookParamsSchema,
        request.params,
        "Invalid route parameters"
      );

      const result = await channelService.handleInboundWebhook(
        params.tenantSlug,
        channel,
        request.body,
        request.headers
      );

      return reply.status(200).send({ data: result });
    });
  }
}
