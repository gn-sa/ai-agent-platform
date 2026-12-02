import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { AgentAlreadyExistsError } from "./agent.errors.js";
import type {
  Agent,
  AgentRepository,
  CreateAgentInput,
  UpdateAgentInput
} from "./agent.types.js";

export class PrismaAgentRepository implements AgentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: CreateAgentInput): Promise<Agent> {
    try {
      return await this.prisma.agent.create({
        data: {
          ...(input.id ? { id: input.id } : {}),
          tenantId: input.tenantId,
          name: input.name,
          instructions: input.instructions,
          model: input.model,
          allowedTools: [...(input.allowedTools ?? [])],
          status: input.status ?? "active"
        }
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const target = Array.isArray(error.meta?.target) ? error.meta.target : [];
        if (target.includes("id") && input.id) {
          throw new AgentAlreadyExistsError("id", input.id);
        }
        throw new AgentAlreadyExistsError("tenantId", input.tenantId);
      }

      throw error;
    }
  }

  async findById(tenantId: string, agentId: string): Promise<Agent | null> {
    return this.prisma.agent.findFirst({
      where: {
        id: agentId,
        tenantId
      }
    });
  }

  async findByTenantId(tenantId: string): Promise<Agent | null> {
    return this.prisma.agent.findUnique({
      where: { tenantId }
    });
  }

  async update(
    tenantId: string,
    agentId: string,
    input: UpdateAgentInput
  ): Promise<Agent | null> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.agent.findFirst({
        where: {
          id: agentId,
          tenantId
        }
      });

      if (!existing) {
        return null;
      }

      return tx.agent.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
          ...(input.model !== undefined ? { model: input.model } : {}),
          ...(input.allowedTools !== undefined
            ? { allowedTools: [...input.allowedTools] }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {})
        }
      });
    });
  }
}
