import type { PrismaClient } from "../../generated/prisma/client.js";
import type {
  CreateLeadSummaryInput,
  LeadSummary,
  LeadSummaryRepository
} from "./lead.types.js";

export class PrismaLeadRepository implements LeadSummaryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: CreateLeadSummaryInput): Promise<LeadSummary> {
    return this.prisma.leadSummary.create({
      data: {
        tenantId: input.tenantId,
        conversationId: input.conversationId,
        channel: input.channel,
        contactName: input.contactName ?? null,
        contactInfo: input.contactInfo ?? null,
        interest: input.interest,
        qualificationLevel: input.qualificationLevel,
        summary: input.summary
      }
    });
  }

  async listByTenant(tenantId: string): Promise<LeadSummary[]> {
    return this.prisma.leadSummary.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" }
    });
  }
}
