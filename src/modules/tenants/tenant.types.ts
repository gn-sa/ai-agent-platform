import type { TenantScheduleConfig } from "../calendar/business-schedule.js";

export type TenantStatus = "active" | "inactive";

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  allowedOrigins: string[];
  scheduleConfig?: TenantScheduleConfig | null | undefined;
  createdAt: Date;
}

export interface CreateTenantInput {
  id?: string;
  name: string;
  slug: string;
  status?: TenantStatus;
  allowedOrigins?: string[];
  scheduleConfig?: TenantScheduleConfig | null | undefined;
}

export interface UpdateTenantInput {
  name?: string;
  status?: TenantStatus;
  allowedOrigins?: string[];
  scheduleConfig?: TenantScheduleConfig | null | undefined;
}

export interface TenantRepository {
  create(input: CreateTenantInput): Promise<Tenant>;
  findAll(): Promise<Tenant[]>;
  findById(id: string): Promise<Tenant | null>;
  findBySlug(slug: string): Promise<Tenant | null>;
  update(id: string, input: UpdateTenantInput): Promise<Tenant | null>;
}
