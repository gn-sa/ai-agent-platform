import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { validateSchema } from "../../shared/http/validation.js";
import type { AgentService } from "../agents/agent.service.js";
import type { AgentEngineService } from "../ai/agent-engine.service.js";
import { ConversationNotFoundError } from "../conversations/conversation.errors.js";
import type { ConversationLockManager } from "../conversations/conversation-lock.js";
import type { ConversationSessionService } from "../conversations/conversation-session.service.js";
import type { ConversationService } from "../conversations/conversation.service.js";
import type { TenantService } from "../tenants/tenant.service.js";
import type { Tenant } from "../tenants/tenant.types.js";
import { WebhookForbiddenError } from "./channel.errors.js";

const MAX_CHAT_MESSAGE_LENGTH = 4000;

const chatParamsSchema = z.object({
  tenantSlug: z
    .string()
    .trim()
    .min(1, "tenantSlug is required")
    .regex(/^[a-z0-9-]+$/, "Invalid tenantSlug format")
});

const chatHistoryParamsSchema = z.object({
  tenantSlug: z
    .string()
    .trim()
    .min(1, "tenantSlug is required")
    .regex(/^[a-z0-9-]+$/, "Invalid tenantSlug format"),
  conversationId: z.string().uuid("Invalid conversationId format")
});

const sendMessageBodySchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(1, "Message is required")
      .max(
        MAX_CHAT_MESSAGE_LENGTH,
        `Message must be at most ${MAX_CHAT_MESSAGE_LENGTH} characters`
      ),
    conversationId: z.string().uuid("Invalid conversationId format").optional()
  })
  .strict();

export interface ChatRouteDependencies {
  tenantService: TenantService;
  agentService: AgentService;
  conversationService: ConversationService;
  agentEngineService: AgentEngineService;
  sessionService: ConversationSessionService;
  lockManager: ConversationLockManager;
  adminFrontendUrl?: string | undefined;
}

function assertAllowedOrigin(
  tenant: Tenant,
  originHeader: string | string[] | undefined,
  adminFrontendUrl?: string
): void {
  if (!tenant.allowedOrigins || tenant.allowedOrigins.length === 0) {
    return;
  }

  if (typeof originHeader !== "string" || originHeader.trim().length === 0) {
    return;
  }

  const normalizedOrigin = originHeader.trim().replace(/\/+$/, "").toLowerCase();
  const normalizedAdminOrigin = adminFrontendUrl
    ?.trim()
    .replace(/\/+$/, "")
    .toLowerCase();

  if (normalizedAdminOrigin && normalizedOrigin === normalizedAdminOrigin) {
    return;
  }

  const isAllowed = tenant.allowedOrigins.some(
    (entry) => entry.trim().replace(/\/+$/, "").toLowerCase() === normalizedOrigin
  );

  if (!isAllowed) {
    throw new WebhookForbiddenError("Origin not allowed for this tenant");
  }
}

export function registerPublicChatRoutes(
  app: FastifyInstance,
  deps: ChatRouteDependencies
): void {
  app.post("/:tenantSlug/messages", async (request, reply) => {
    const params = validateSchema(chatParamsSchema, request.params, "Invalid route parameters");
    const body = validateSchema(sendMessageBodySchema, request.body);

    const tenant = await deps.tenantService.resolveBySlug(params.tenantSlug);
    assertAllowedOrigin(tenant, request.headers.origin, deps.adminFrontendUrl);
    const agent = await deps.agentService.resolveActiveAgentForTenant(tenant.id);

    if (body.conversationId) {
      const sessionHeader = request.headers["x-visitor-session"];
      const rawToken = typeof sessionHeader === "string" ? sessionHeader : undefined;

      await deps.sessionService.validateSession(
        tenant.id,
        body.conversationId,
        rawToken
      );

      const conversation = await deps.conversationService.getConversationById(
        tenant.id,
        body.conversationId
      );

      if (conversation.agentId !== agent.id) {
        throw new ConversationNotFoundError(conversation.id);
      }

      const release = await deps.lockManager.acquire(conversation.id);
      try {
        const result = await deps.agentEngineService.runTurn({
          tenantId: tenant.id,
          conversationId: conversation.id,
          userMessage: body.message
        });

        return reply.status(200).send({
          data: {
            conversationId: conversation.id,
            ...(result.aiPaused ? { aiPaused: true } : {}),
            message: result.assistantMessage
              ? {
                  id: result.assistantMessage.id,
                  role: result.assistantMessage.role,
                  content: result.assistantMessage.content,
                  createdAt: result.assistantMessage.createdAt
                }
              : null
          }
        });
      } finally {
        await release();
      }
    }

    const conversation = await deps.conversationService.createConversation({
      tenantId: tenant.id,
      agentId: agent.id,
      channel: "web"
    });

    const session = await deps.sessionService.createSession(tenant.id, conversation.id);
    const release = await deps.lockManager.acquire(conversation.id);

    try {
      const result = await deps.agentEngineService.runTurn({
        tenantId: tenant.id,
        conversationId: conversation.id,
        userMessage: body.message
      });

      return reply.status(200).send({
        data: {
          conversationId: conversation.id,
          sessionToken: session.sessionToken,
          expiresAt: session.expiresAt,
          ...(result.aiPaused ? { aiPaused: true } : {}),
          message: result.assistantMessage
            ? {
                id: result.assistantMessage.id,
                role: result.assistantMessage.role,
                content: result.assistantMessage.content,
                createdAt: result.assistantMessage.createdAt
              }
            : null
        }
      });
    } finally {
      await release();
    }
  });

  app.get("/:tenantSlug/conversations/:conversationId/messages", async (request, reply) => {
    const params = validateSchema(
      chatHistoryParamsSchema,
      request.params,
      "Invalid route parameters"
    );

    const tenant = await deps.tenantService.resolveBySlug(params.tenantSlug);
    assertAllowedOrigin(tenant, request.headers.origin, deps.adminFrontendUrl);

    const sessionHeader = request.headers["x-visitor-session"];
    const rawToken = typeof sessionHeader === "string" ? sessionHeader : undefined;

    await deps.sessionService.validateSession(
      tenant.id,
      params.conversationId,
      rawToken
    );

    const messages = await deps.conversationService.getMessages(
      tenant.id,
      params.conversationId
    );

    return reply.status(200).send({
      data: {
        conversationId: params.conversationId,
        messages: messages.map((msg) => ({
          id: msg.id,
          role: msg.role,
          content: msg.content,
          createdAt: msg.createdAt
        }))
      }
    });
  });
}
