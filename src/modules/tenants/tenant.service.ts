import {
  resolveScheduleConfig,
  type TenantScheduleConfig
} from "../calendar/business-schedule.js";
import { TenantInactiveError, TenantNotFoundError } from "./tenant.errors.js";
import type {
  CreateTenantInput,
  Tenant,
  TenantRepository,
  TenantWhatsAppConfig,
  UpdateTenantInput
} from "./tenant.types.js";

function normalizeAllowedOrigins(origins?: string[]): string[] | undefined {
  if (!origins) {
    return undefined;
  }

  const normalized = origins
    .map((entry) => entry.trim().replace(/\/+$/, "").toLowerCase())
    .filter((entry) => entry.length > 0);

  return Array.from(new Set(normalized));
}

export class TenantService {
  constructor(private readonly repository: TenantRepository) {}

  async createTenant(input: CreateTenantInput): Promise<Tenant> {
    const allowedOrigins = normalizeAllowedOrigins(input.allowedOrigins);
    return this.repository.create({
      ...input,
      ...(allowedOrigins !== undefined ? { allowedOrigins } : {})
    });
  }

  async listTenants(): Promise<Tenant[]> {
    return this.repository.findAll();
  }

  async updateTenant(tenantId: string, input: UpdateTenantInput): Promise<Tenant> {
    const allowedOrigins = normalizeAllowedOrigins(input.allowedOrigins);
    const updated = await this.repository.update(tenantId, {
      ...input,
      ...(allowedOrigins !== undefined ? { allowedOrigins } : {})
    });
    if (!updated) {
      throw new TenantNotFoundError(tenantId);
    }

    return updated;
  }

  async getById(id: string): Promise<Tenant> {
    const tenant = await this.repository.findById(id);
    if (!tenant) {
      throw new TenantNotFoundError(id);
    }

    return tenant;
  }

  async getScheduleConfig(tenantId: string): Promise<TenantScheduleConfig> {
    const tenant = await this.getById(tenantId);
    return resolveScheduleConfig(tenant.scheduleConfig ?? null);
  }

  async updateScheduleConfig(
    tenantId: string,
    config: TenantScheduleConfig
  ): Promise<TenantScheduleConfig> {
    const normalized = resolveScheduleConfig(config);
    await this.updateTenant(tenantId, { scheduleConfig: normalized });
    return normalized;
  }

  async getWhatsAppConfig(tenantId: string): Promise<TenantWhatsAppConfig> {
    const tenant = await this.getById(tenantId);
    const existing = tenant.whatsappConfig;
    return {
      provider: existing?.provider ?? "NONE",
      debounceMs: existing?.debounceMs ?? 4000,
      humanTakeoverMinutes: existing?.humanTakeoverMinutes ?? 45,
      ignoredPhones: existing?.ignoredPhones ?? [],
      ignoreGroups: existing?.ignoreGroups ?? true,
      ...(existing?.metaPhoneNumberId ? { metaPhoneNumberId: existing.metaPhoneNumberId } : {}),
      ...(existing?.metaAccessToken ? { metaAccessToken: existing.metaAccessToken } : {}),
      ...(existing?.metaVerifyToken ? { metaVerifyToken: existing.metaVerifyToken } : {}),
      ...(existing?.metaAppSecret ? { metaAppSecret: existing.metaAppSecret } : {}),
      ...(existing?.evolutionBaseUrl ? { evolutionBaseUrl: existing.evolutionBaseUrl } : {}),
      ...(existing?.evolutionApiKey ? { evolutionApiKey: existing.evolutionApiKey } : {}),
      ...(existing?.evolutionInstanceName
        ? { evolutionInstanceName: existing.evolutionInstanceName }
        : {})
    };
  }

  async updateWhatsAppConfig(
    tenantId: string,
    config: TenantWhatsAppConfig
  ): Promise<TenantWhatsAppConfig> {
    const normalized: TenantWhatsAppConfig = {
      ...config,
      debounceMs: config.debounceMs ?? 4000,
      humanTakeoverMinutes: config.humanTakeoverMinutes ?? 45,
      ignoredPhones: config.ignoredPhones ?? [],
      ignoreGroups: config.ignoreGroups ?? true
    };
    await this.updateTenant(tenantId, { whatsappConfig: normalized });
    return normalized;
  }

  async resolveById(trustedTenantId: string): Promise<Tenant> {
    const tenant = await this.repository.findById(trustedTenantId);
    return this.ensureActiveTenant(tenant, trustedTenantId);
  }

  async resolveBySlug(trustedSlug: string): Promise<Tenant> {
    const tenant = await this.repository.findBySlug(trustedSlug);
    return this.ensureActiveTenant(tenant, trustedSlug);
  }

  private ensureActiveTenant(tenant: Tenant | null, identifier: string): Tenant {
    if (!tenant) {
      throw new TenantNotFoundError(identifier);
    }

    if (tenant.status !== "active") {
      throw new TenantInactiveError(tenant.id);
    }

    return tenant;
  }
}
