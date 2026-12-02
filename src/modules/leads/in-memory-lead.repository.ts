import { randomUUID } from "node:crypto";
import type {
  CreateLeadSummaryInput,
  LeadSummary,
  LeadSummaryRepository
} from "./lead.types.js";

export class InMemoryLeadRepository implements LeadSummaryRepository {
  private readonly leads: LeadSummary[] = [];

  async create(input: CreateLeadSummaryInput): Promise<LeadSummary> {
    const lead: LeadSummary = {
      id: randomUUID(),
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      channel: input.channel,
      contactName: input.contactName ?? null,
      contactInfo: input.contactInfo ?? null,
      interest: input.interest,
      qualificationLevel: input.qualificationLevel,
      summary: input.summary,
      createdAt: new Date()
    };

    this.leads.push(lead);
    return lead;
  }

  async listByTenant(tenantId: string): Promise<LeadSummary[]> {
    return this.leads
      .filter((lead) => lead.tenantId === tenantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
}
