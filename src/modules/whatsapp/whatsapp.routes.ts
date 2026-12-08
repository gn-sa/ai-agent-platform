import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { TenantService } from "../tenants/tenant.service.js";
import type { TenantWhatsAppConfig } from "../tenants/tenant.types.js";
import type { WhatsAppOrchestratorService } from "./whatsapp-orchestrator.service.js";
import { normalizeIgnoredPhone } from "./whatsapp.types.js";

const tenantSlugParamsSchema = z.object({
  tenantSlug: z.string().trim().min(1)
});

const tenantIdParamsSchema = z.object({
  tenantId: z.string().uuid("Invalid tenantId format")
});

const updateWhatsAppConfigBodySchema = z.object({
  provider: z.enum(["NONE", "META_CLOUD", "EVOLUTION"]),
  debounceMs: z.coerce.number().int().min(0).max(60000).optional(),
  humanTakeoverMinutes: z.coerce.number().int().min(1).max(1440).optional(),
  ignoredPhones: z.array(z.string()).optional(),
  ignoreGroups: z.boolean().optional(),
  metaPhoneNumberId: z.string().trim().optional(),
  metaAccessToken: z.string().trim().optional(),
  metaVerifyToken: z.string().trim().optional(),
  metaAppSecret: z.string().trim().optional(),
  evolutionBaseUrl: z.string().trim().optional(),
  evolutionApiKey: z.string().trim().optional(),
  evolutionInstanceName: z.string().trim().optional()
});

function maskSecret(value?: string): string | undefined {
  if (!value || value.trim().length === 0) {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length <= 4) {
    return "••••";
  }
  return `••••${trimmed.slice(-4)}`;
}

function isMaskedValue(value?: string): boolean {
  return Boolean(value && value.startsWith("••••"));
}

export function maskWhatsAppConfig(config: TenantWhatsAppConfig): {
  provider: TenantWhatsAppConfig["provider"];
  debounceMs: number;
  humanTakeoverMinutes: number;
  ignoredPhones: string[];
  ignoreGroups: boolean;
  metaPhoneNumberId?: string;
  metaAccessToken?: string;
  metaVerifyToken?: string;
  metaAppSecret?: string;
  hasMetaAccessToken: boolean;
  hasMetaVerifyToken: boolean;
  hasMetaAppSecret: boolean;
  evolutionBaseUrl?: string;
  evolutionApiKey?: string;
  evolutionInstanceName?: string;
  hasEvolutionApiKey: boolean;
} {
  const maskedAccessToken = maskSecret(config.metaAccessToken);
  const maskedVerifyToken = maskSecret(config.metaVerifyToken);
  const maskedAppSecret = maskSecret(config.metaAppSecret);
  const maskedEvolutionKey = maskSecret(config.evolutionApiKey);

  return {
    provider: config.provider,
    debounceMs: config.debounceMs ?? 4000,
    humanTakeoverMinutes: config.humanTakeoverMinutes ?? 45,
    ignoredPhones: config.ignoredPhones ?? [],
    ignoreGroups: config.ignoreGroups ?? true,
    ...(config.metaPhoneNumberId ? { metaPhoneNumberId: config.metaPhoneNumberId } : {}),
    ...(maskedAccessToken ? { metaAccessToken: maskedAccessToken } : {}),
    ...(maskedVerifyToken ? { metaVerifyToken: maskedVerifyToken } : {}),
    ...(maskedAppSecret ? { metaAppSecret: maskedAppSecret } : {}),
    hasMetaAccessToken: Boolean(config.metaAccessToken),
    hasMetaVerifyToken: Boolean(config.metaVerifyToken),
    hasMetaAppSecret: Boolean(config.metaAppSecret),
    ...(config.evolutionBaseUrl ? { evolutionBaseUrl: config.evolutionBaseUrl } : {}),
    ...(maskedEvolutionKey ? { evolutionApiKey: maskedEvolutionKey } : {}),
    ...(config.evolutionInstanceName
      ? { evolutionInstanceName: config.evolutionInstanceName }
      : {}),
    hasEvolutionApiKey: Boolean(config.evolutionApiKey)
  };
}

export function registerWhatsAppWebhookRoutes(
  app: FastifyInstance,
  orchestrator: WhatsAppOrchestratorService
): void {
  app.get("/whatsapp/meta", async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, string | undefined>;
    const mode = query["hub.mode"];
    const verifyToken = query["hub.verify_token"];
    const challenge = query["hub.challenge"];

    if (mode !== "subscribe" || !verifyToken || !challenge) {
      return reply.status(403).send({ error: "Forbidden" });
    }

    const valid = await orchestrator.resolveTenantForMetaVerify(verifyToken);
    if (!valid) {
      return reply.status(403).send({ error: "Invalid verify token" });
    }

    return reply.status(200).type("text/plain").send(challenge);
  });

  app.post("/whatsapp/meta/:tenantSlug", async (request, reply) => {
    const params = validateSchema(
      tenantSlugParamsSchema,
      request.params,
      "Invalid route parameters"
    );

    await orchestrator.validateWebhookTenant("META_CLOUD", params.tenantSlug);

    void orchestrator
      .handleInboundWebhook("META_CLOUD", params.tenantSlug, request.body, request.headers)
      .catch((error) => {
        request.log.error(error, "Error processing Meta WhatsApp webhook");
      });

    return reply.status(200).send({ received: true });
  });

  app.post("/whatsapp/evolution/:tenantSlug", async (request, reply) => {
    const params = validateSchema(
      tenantSlugParamsSchema,
      request.params,
      "Invalid route parameters"
    );

    await orchestrator.validateWebhookTenant("EVOLUTION", params.tenantSlug);

    void orchestrator
      .handleInboundWebhook("EVOLUTION", params.tenantSlug, request.body, request.headers)
      .catch((error) => {
        request.log.error(error, "Error processing Evolution WhatsApp webhook");
      });

    return reply.status(200).send({ received: true });
  });
}

export function registerWhatsAppAdminRoutes(
  app: FastifyInstance,
  tenantService: TenantService
): void {
  app.get("/tenants/:tenantId/whatsapp", async (request, reply) => {
    const params = validateSchema(
      tenantIdParamsSchema,
      request.params,
      "Invalid route parameters"
    );

    const config = await tenantService.getWhatsAppConfig(params.tenantId);
    return reply.status(200).send({ data: maskWhatsAppConfig(config) });
  });

  app.put("/tenants/:tenantId/whatsapp", async (request, reply) => {
    const params = validateSchema(
      tenantIdParamsSchema,
      request.params,
      "Invalid route parameters"
    );
    const body = validateSchema(updateWhatsAppConfigBodySchema, request.body);
    const existing = await tenantService.getWhatsAppConfig(params.tenantId);

    const resolveSecret = (incoming?: string, current?: string): string | undefined => {
      if (incoming === undefined) {
        return current;
      }
      if (incoming === "") {
        return undefined;
      }
      if (isMaskedValue(incoming)) {
        return current;
      }
      return incoming;
    };

    const metaAccessToken = resolveSecret(body.metaAccessToken, existing.metaAccessToken);
    const metaVerifyToken = resolveSecret(body.metaVerifyToken, existing.metaVerifyToken);
    const metaAppSecret = resolveSecret(body.metaAppSecret, existing.metaAppSecret);
    const evolutionApiKey = resolveSecret(body.evolutionApiKey, existing.evolutionApiKey);

    const sanitizeIgnoredPhones = (phones?: string[]): string[] => {
      if (!phones) {
        return existing.ignoredPhones ?? [];
      }
      const unique = new Set<string>();
      for (const raw of phones) {
        const normalized = normalizeIgnoredPhone(raw);
        if (normalized) {
          unique.add(normalized);
        }
      }
      return Array.from(unique);
    };

    const nextConfig: TenantWhatsAppConfig = {
      provider: body.provider,
      debounceMs: body.debounceMs ?? existing.debounceMs ?? 4000,
      humanTakeoverMinutes:
        body.humanTakeoverMinutes ?? existing.humanTakeoverMinutes ?? 45,
      ignoredPhones: sanitizeIgnoredPhones(body.ignoredPhones),
      ignoreGroups: body.ignoreGroups ?? existing.ignoreGroups ?? true,
      ...(body.metaPhoneNumberId
        ? { metaPhoneNumberId: body.metaPhoneNumberId }
        : body.metaPhoneNumberId === undefined && existing.metaPhoneNumberId
          ? { metaPhoneNumberId: existing.metaPhoneNumberId }
          : {}),
      ...(metaAccessToken ? { metaAccessToken } : {}),
      ...(metaVerifyToken ? { metaVerifyToken } : {}),
      ...(metaAppSecret ? { metaAppSecret } : {}),
      ...(body.evolutionBaseUrl
        ? { evolutionBaseUrl: body.evolutionBaseUrl }
        : body.evolutionBaseUrl === undefined && existing.evolutionBaseUrl
          ? { evolutionBaseUrl: existing.evolutionBaseUrl }
          : {}),
      ...(evolutionApiKey ? { evolutionApiKey } : {}),
      ...(body.evolutionInstanceName
        ? { evolutionInstanceName: body.evolutionInstanceName }
        : body.evolutionInstanceName === undefined && existing.evolutionInstanceName
          ? { evolutionInstanceName: existing.evolutionInstanceName }
          : {})
    };

    const saved = await tenantService.updateWhatsAppConfig(params.tenantId, nextConfig);
    return reply.status(200).send({ data: maskWhatsAppConfig(saved) });
  });
}
