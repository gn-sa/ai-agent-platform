import type { TenantService } from "../tenants/tenant.service.js";
import type {
  CreateLeadSummaryInput,
  LeadSummary,
  LeadSummaryRepository
} from "./lead.types.js";

export class LeadService {
  constructor(
    private readonly leadRepository: LeadSummaryRepository,
    private readonly tenantService: TenantService
  ) {}

  async saveLeadSummary(input: CreateLeadSummaryInput): Promise<LeadSummary> {
    await this.tenantService.getById(input.tenantId);
    return this.leadRepository.create(input);
  }

  async listLeadsByTenant(tenantId: string): Promise<LeadSummary[]> {
    await this.tenantService.getById(tenantId);
    return this.leadRepository.listByTenant(tenantId);
  }
}
