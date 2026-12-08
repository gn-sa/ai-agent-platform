import {
  Prisma,
  type PrismaClient,
  type Tenant as PrismaTenant
} from "../../generated/prisma/client.js";
import type { TenantScheduleConfig } from "../calendar/business-schedule.js";
import { TenantAlreadyExistsError } from "./tenant.errors.js";
import type {
  CreateTenantInput,
  Tenant,
  TenantRepository,
  TenantWhatsAppConfig,
  UpdateTenantInput
} from "./tenant.types.js";

function toDomainTenant(record: PrismaTenant): Tenant {
  return {
    id: record.id,
    name: record.name,
    slug: record.slug,
    status: record.status,
    allowedOrigins: record.allowedOrigins,
    scheduleConfig: (record.scheduleConfig as TenantScheduleConfig | null) ?? null,
    whatsappConfig: (record.whatsappConfig as TenantWhatsAppConfig | null) ?? null,
    createdAt: record.createdAt
  };
}

export class PrismaTenantRepository implements TenantRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: CreateTenantInput): Promise<Tenant> {
    try {
      const created = await this.prisma.tenant.create({
        data: {
          ...(input.id ? { id: input.id } : {}),
          name: input.name,
          slug: input.slug,
          status: input.status ?? "active",
          allowedOrigins: [...(input.allowedOrigins ?? [])],
          ...(input.scheduleConfig !== undefined
            ? {
                scheduleConfig:
                  input.scheduleConfig === null
                    ? Prisma.JsonNull
                    : (input.scheduleConfig as unknown as Prisma.InputJsonValue)
              }
            : {}),
          ...(input.whatsappConfig !== undefined
            ? {
                whatsappConfig:
                  input.whatsappConfig === null
                    ? Prisma.JsonNull
                    : (input.whatsappConfig as unknown as Prisma.InputJsonValue)
              }
            : {})
        }
      });

      return toDomainTenant(created);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const target = Array.isArray(error.meta?.target) ? error.meta.target : [];
        if (target.includes("id") && input.id) {
          throw new TenantAlreadyExistsError("id", input.id);
        }
        throw new TenantAlreadyExistsError("slug", input.slug);
      }

      throw error;
    }
  }

  async findAll(): Promise<Tenant[]> {
    const records = await this.prisma.tenant.findMany({
      orderBy: { createdAt: "desc" }
    });
    return records.map(toDomainTenant);
  }

  async findById(id: string): Promise<Tenant | null> {
    const record = await this.prisma.tenant.findUnique({
      where: { id }
    });
    return record ? toDomainTenant(record) : null;
  }

  async findBySlug(slug: string): Promise<Tenant | null> {
    const record = await this.prisma.tenant.findUnique({
      where: { slug }
    });
    return record ? toDomainTenant(record) : null;
  }

  async update(id: string, input: UpdateTenantInput): Promise<Tenant | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.tenant.findUnique({
        where: { id }
      });

      if (!existing) {
        return null;
      }

      const updated = await tx.tenant.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.allowedOrigins !== undefined
            ? { allowedOrigins: [...input.allowedOrigins] }
            : {}),
          ...(input.scheduleConfig !== undefined
            ? {
                scheduleConfig:
                  input.scheduleConfig === null
                    ? Prisma.JsonNull
                    : (input.scheduleConfig as unknown as Prisma.InputJsonValue)
              }
            : {}),
          ...(input.whatsappConfig !== undefined
            ? {
                whatsappConfig:
                  input.whatsappConfig === null
                    ? Prisma.JsonNull
                    : (input.whatsappConfig as unknown as Prisma.InputJsonValue)
              }
            : {})
        }
      });

      return toDomainTenant(updated);
    });
  }
}
