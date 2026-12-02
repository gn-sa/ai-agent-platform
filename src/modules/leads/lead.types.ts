export type QualificationLevel = "hot" | "warm" | "cold";

export interface LeadSummary {
  id: string;
  tenantId: string;
  conversationId: string;
  channel: string;
  contactName: string | null;
  contactInfo: string | null;
  interest: string;
  qualificationLevel: string;
  summary: string;
  createdAt: Date;
}

export interface CreateLeadSummaryInput {
  tenantId: string;
  conversationId: string;
  channel: string;
  contactName?: string | null | undefined;
  contactInfo?: string | null | undefined;
  interest: string;
  qualificationLevel: QualificationLevel;
  summary: string;
}

export interface LeadSummaryRepository {
  create(input: CreateLeadSummaryInput): Promise<LeadSummary>;
  listByTenant(tenantId: string): Promise<LeadSummary[]>;
}
