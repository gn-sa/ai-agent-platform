import type { PrismaClient } from "../../generated/prisma/client.js";
import type {
  Conversation,
  ConversationRepository,
  CreateConversationInput
} from "./conversation.types.js";

export class PrismaConversationRepository implements ConversationRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: CreateConversationInput): Promise<Conversation> {
    return this.prisma.conversation.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        tenantId: input.tenantId,
        agentId: input.agentId,
        channel: input.channel,
        ...(input.visitorId ? { visitorId: input.visitorId } : {}),
        ...(input.externalContactId ? { externalContactId: input.externalContactId } : {}),
        status: "open"
      }
    });
  }

  async findById(tenantId: string, conversationId: string): Promise<Conversation | null> {
    return this.prisma.conversation.findFirst({
      where: {
        id: conversationId,
        tenantId
      }
    });
  }

  async findAllByTenantId(tenantId: string): Promise<Conversation[]> {
    return this.prisma.conversation.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" }
    });
  }

  async findLatestOpenByVisitor(
    tenantId: string,
    channel: string,
    visitorId: string
  ): Promise<Conversation | null> {
    return this.prisma.conversation.findFirst({
      where: {
        tenantId,
        channel,
        visitorId,
        status: "open"
      },
      orderBy: { createdAt: "desc" }
    });
  }

  async findLatestOpenByExternalContact(
    tenantId: string,
    channel: string,
    externalContactId: string
  ): Promise<Conversation | null> {
    return this.prisma.conversation.findFirst({
      where: {
        tenantId,
        channel,
        externalContactId,
        status: "open"
      },
      orderBy: { createdAt: "desc" }
    });
  }

  async setHumanPausedUntil(
    tenantId: string,
    conversationId: string,
    pausedUntil: Date | null
  ): Promise<Conversation | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.conversation.findFirst({
        where: {
          id: conversationId,
          tenantId
        }
      });

      if (!existing) {
        return null;
      }

      return tx.conversation.update({
        where: { id: existing.id },
        data: { humanPausedUntil: pausedUntil }
      });
    });
  }

  async requestHandoff(
    tenantId: string,
    conversationId: string,
    reason: string,
    summary: string
  ): Promise<Conversation | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.conversation.findFirst({
        where: {
          id: conversationId,
          tenantId
        }
      });

      if (!existing) {
        return null;
      }

      return tx.conversation.update({
        where: { id: existing.id },
        data: {
          aiPaused: true,
          handoffRequestedAt: new Date(),
          handoffReason: reason,
          handoffSummary: summary
        }
      });
    });
  }

  async resumeAiById(conversationId: string): Promise<Conversation | null> {
    const existing = await this.prisma.conversation.findUnique({
      where: { id: conversationId }
    });

    if (!existing) {
      return null;
    }

    return this.prisma.conversation.update({
      where: { id: conversationId },
      data: { aiPaused: false }
    });
  }

  async close(tenantId: string, conversationId: string): Promise<Conversation | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.conversation.findFirst({
        where: {
          id: conversationId,
          tenantId
        }
      });

      if (!existing) {
        return null;
      }

      return tx.conversation.update({
        where: { id: existing.id },
        data: { status: "closed" }
      });
    });
  }
}
