import type { FastifyInstance } from "fastify";
import {
  AgentAlreadyExistsError,
  AgentInactiveError,
  AgentNotFoundError,
  InvalidAgentToolsError
} from "../../modules/agents/agent.errors.js";
import {
  AIProviderError,
  AllProvidersFailedError,
  NoProviderAvailableError,
  TenantConsumptionLimitError
} from "../../modules/ai/ai.errors.js";
import {
  ConversationClosedError,
  ConversationNotFoundError
} from "../../modules/conversations/conversation.errors.js";
import { ConversationBusyError } from "../../modules/conversations/conversation-lock.js";
import {
  CalendarConnectTokenError,
  CalendarOAuthNotConfiguredError,
  CalendarOAuthStateError
} from "../../modules/calendar/calendar.errors.js";
import {
  MercadoLivreOAuthNotConfiguredError,
  MercadoLivreOAuthStateError
} from "../../modules/mercadolivre/mercado-livre.errors.js";
import { WebhookForbiddenError } from "../../modules/channels/channel.errors.js";
import { KnowledgeDocumentNotFoundError } from "../../modules/knowledge/knowledge.errors.js";
import {
  TenantAlreadyExistsError,
  TenantInactiveError,
  TenantNotFoundError
} from "../../modules/tenants/tenant.errors.js";
import { UnauthorizedError } from "./admin-auth.js";
import { RateLimitExceededError } from "./rate-limit.js";
import { HttpValidationError } from "./validation.js";

interface ErrorMapping {
  statusCode: number;
  code: string;
}

function mapDomainError(error: Error): ErrorMapping | null {
  if (
    error instanceof InvalidAgentToolsError ||
    error instanceof CalendarOAuthNotConfiguredError ||
    error instanceof CalendarOAuthStateError ||
    error instanceof MercadoLivreOAuthNotConfiguredError ||
    error instanceof MercadoLivreOAuthStateError
  ) {
    return { statusCode: 400, code: "VALIDATION_ERROR" };
  }

  if (
    error instanceof TenantNotFoundError ||
    error instanceof AgentNotFoundError ||
    error instanceof ConversationNotFoundError ||
    error instanceof KnowledgeDocumentNotFoundError
  ) {
    return { statusCode: 404, code: "NOT_FOUND" };
  }

  if (
    error instanceof TenantAlreadyExistsError ||
    error instanceof AgentAlreadyExistsError ||
    error instanceof ConversationClosedError
  ) {
    return { statusCode: 409, code: "CONFLICT" };
  }

  if (
    error instanceof TenantInactiveError ||
    error instanceof AgentInactiveError ||
    error instanceof WebhookForbiddenError
  ) {
    return { statusCode: 403, code: "FORBIDDEN" };
  }

  if (error instanceof TenantConsumptionLimitError) {
    return { statusCode: 429, code: "RATE_LIMIT_EXCEEDED" };
  }

  if (error instanceof ConversationBusyError) {
    return { statusCode: 409, code: "CONVERSATION_BUSY" };
  }

  return null;
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof RateLimitExceededError) {
      if (error.retryAfterSeconds !== undefined) {
        reply.header("Retry-After", String(error.retryAfterSeconds));
      }
      return reply.status(429).send({
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests"
        }
      });
    }

    if (error instanceof CalendarConnectTokenError) {
      return reply.status(401).send({
        error: {
          code: "INVALID_CONNECT_TOKEN",
          message: error.message
        }
      });
    }

    if (error instanceof UnauthorizedError) {
      return reply.status(401).send({
        error: {
          code: "UNAUTHORIZED",
          message: "Unauthorized"
        }
      });
    }

    if (error instanceof HttpValidationError) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: error.message,
          details: error.details
        }
      });
    }

    if (
      error instanceof NoProviderAvailableError ||
      error instanceof AllProvidersFailedError ||
      error instanceof AIProviderError
    ) {
      app.log.error(error);
      return reply.status(503).send({
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "AI service is temporarily unavailable"
        }
      });
    }

    if (error instanceof Error) {
      const mapped = mapDomainError(error);
      if (mapped) {
        return reply.status(mapped.statusCode).send({
          error: {
            code: mapped.code,
            message: error.message
          }
        });
      }
    }

    const fastifyStatus =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof (error as { statusCode?: unknown }).statusCode === "number"
        ? (error as { statusCode: number }).statusCode
        : 500;

    if (fastifyStatus >= 400 && fastifyStatus < 500) {
      const message = error instanceof Error ? error.message : "Bad request";
      return reply.status(fastifyStatus).send({
        error: {
          code: "BAD_REQUEST",
          message
        }
      });
    }

    app.log.error(error);
    return reply.status(500).send({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected internal error occurred"
      }
    });
  });
}
