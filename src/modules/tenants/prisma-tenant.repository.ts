import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { TenantAlreadyExistsError } from "./tenant.errors.js";
import type {
  CreateTenantInput,
  Tenant,
  TenantRepository,
  UpdateTenantInput
} from "./tenant.types.js";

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
          allowedOrigins: [...(input.allowedOrigins ?? [])]
        }
      });

      return created;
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
    return this.prisma.tenant.findMany({
      orderBy: { createdAt: "desc" }
    });
  }

  async findById(id: string): Promise<Tenant | null> {
    return this.prisma.tenant.findUnique({
      where: { id }
    });
  }

  async findBySlug(slug: string): Promise<Tenant | null> {
    return this.prisma.tenant.findUnique({
      where: { slug }
    });
  }

  async update(id: string, input: UpdateTenantInput): Promise<Tenant | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.tenant.findUnique({
        where: { id }
      });

      if (!existing) {
        return null;
      }

      return tx.tenant.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.allowedOrigins !== undefined
            ? { allowedOrigins: [...input.allowedOrigins] }
            : {})
        }
      });
    });
  }
}
