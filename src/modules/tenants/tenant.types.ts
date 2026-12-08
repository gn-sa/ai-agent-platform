import type { TenantScheduleConfig } from "../calendar/business-schedule.js";

export type TenantStatus = "active" | "inactive";

export type WhatsAppProviderType = "NONE" | "META_CLOUD" | "EVOLUTION";

export interface TenantWhatsAppConfig {
  provider: WhatsAppProviderType;
  debounceMs?: number;
  humanTakeoverMinutes?: number;
  ignoredPhones?: string[];
  ignoreGroups?: boolean;
  // Meta Cloud API
  metaPhoneNumberId?: string;
  metaAccessToken?: string;
  metaVerifyToken?: string;
  metaAppSecret?: string;
  // Evolution API
  evolutionBaseUrl?: string;
  evolutionApiKey?: string;
  evolutionInstanceName?: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  allowedOrigins: string[];
  scheduleConfig?: TenantScheduleConfig | null | undefined;
  whatsappConfig?: TenantWhatsAppConfig | null | undefined;
  createdAt: Date;
}

export interface CreateTenantInput {
  id?: string;
  name: string;
  slug: string;
  status?: TenantStatus;
  allowedOrigins?: string[];
  scheduleConfig?: TenantScheduleConfig | null | undefined;
  whatsappConfig?: TenantWhatsAppConfig | null | undefined;
}

export interface UpdateTenantInput {
  name?: string;
  status?: TenantStatus;
  allowedOrigins?: string[];
  scheduleConfig?: TenantScheduleConfig | null | undefined;
  whatsappConfig?: TenantWhatsAppConfig | null | undefined;
}

export interface TenantRepository {
  create(input: CreateTenantInput): Promise<Tenant>;
  findAll(): Promise<Tenant[]>;
  findById(id: string): Promise<Tenant | null>;
  findBySlug(slug: string): Promise<Tenant | null>;
  update(id: string, input: UpdateTenantInput): Promise<Tenant | null>;
}
