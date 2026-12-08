import { randomUUID } from "node:crypto";
import { TenantAlreadyExistsError } from "./tenant.errors.js";
import type {
  CreateTenantInput,
  Tenant,
  TenantRepository,
  UpdateTenantInput
} from "./tenant.types.js";

export class InMemoryTenantRepository implements TenantRepository {
  private readonly tenantsById = new Map<string, Tenant>();

  async create(input: CreateTenantInput): Promise<Tenant> {
    const id = input.id ?? randomUUID();

    if (this.tenantsById.has(id)) {
      throw new TenantAlreadyExistsError("id", id);
    }

    const existingBySlug = await this.findBySlug(input.slug);
    if (existingBySlug) {
      throw new TenantAlreadyExistsError("slug", input.slug);
    }

    const tenant: Tenant = {
      id,
      name: input.name,
      slug: input.slug,
      status: input.status ?? "active",
      allowedOrigins: [...(input.allowedOrigins ?? [])],
      scheduleConfig: input.scheduleConfig ?? null,
      whatsappConfig: input.whatsappConfig ?? null,
      createdAt: new Date()
    };

    this.tenantsById.set(tenant.id, tenant);
    return tenant;
  }

  async findAll(): Promise<Tenant[]> {
    return Array.from(this.tenantsById.values()).sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    );
  }

  async findById(id: string): Promise<Tenant | null> {
    return this.tenantsById.get(id) ?? null;
  }

  async findBySlug(slug: string): Promise<Tenant | null> {
    for (const tenant of this.tenantsById.values()) {
      if (tenant.slug === slug) {
        return tenant;
      }
    }

    return null;
  }

  async update(id: string, input: UpdateTenantInput): Promise<Tenant | null> {
    const existing = this.tenantsById.get(id);
    if (!existing) {
      return null;
    }

    const updated: Tenant = {
      ...existing,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.allowedOrigins !== undefined
        ? { allowedOrigins: [...input.allowedOrigins] }
        : {}),
      ...(input.scheduleConfig !== undefined
        ? { scheduleConfig: input.scheduleConfig }
        : {}),
      ...(input.whatsappConfig !== undefined
        ? { whatsappConfig: input.whatsappConfig }
        : {})
    };

    this.tenantsById.set(id, updated);
    return updated;
  }
}
