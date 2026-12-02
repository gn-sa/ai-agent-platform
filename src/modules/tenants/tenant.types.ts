export type TenantStatus = "active" | "inactive";

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  createdAt: Date;
}

export interface CreateTenantInput {
  id?: string;
  name: string;
  slug: string;
  status?: TenantStatus;
}

export interface UpdateTenantInput {
  name?: string;
  status?: TenantStatus;
}

export interface TenantRepository {
  create(input: CreateTenantInput): Promise<Tenant>;
  findAll(): Promise<Tenant[]>;
  findById(id: string): Promise<Tenant | null>;
  findBySlug(slug: string): Promise<Tenant | null>;
  update(id: string, input: UpdateTenantInput): Promise<Tenant | null>;
}
