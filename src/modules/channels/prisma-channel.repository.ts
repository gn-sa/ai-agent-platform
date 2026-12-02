import type { PrismaClient } from "../../generated/prisma/client.js";
import type {
  ChannelConnection,
  ChannelConnectionRepository,
  ChannelType,
  UpsertChannelConnectionInput
} from "./channel.types.js";

export class PrismaChannelRepository implements ChannelConnectionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listByTenant(tenantId: string): Promise<ChannelConnection[]> {
    return this.prisma.channelConnection.findMany({
      where: { tenantId },
      orderBy: { channel: "asc" }
    });
  }

  async findByTenantAndChannel(
    tenantId: string,
    channel: ChannelType
  ): Promise<ChannelConnection | null> {
    return this.prisma.channelConnection.findUnique({
      where: {
        tenantId_channel: {
          tenantId,
          channel
        }
      }
    });
  }

  async upsert(
    tenantId: string,
    channel: ChannelType,
    input: UpsertChannelConnectionInput
  ): Promise<ChannelConnection> {
    return this.prisma.channelConnection.upsert({
      where: {
        tenantId_channel: {
          tenantId,
          channel
        }
      },
      create: {
        tenantId,
        channel,
        provider: input.provider,
        status: input.status,
        verifyToken: input.verifyToken ?? null,
        accessToken: input.accessToken ?? null,
        externalAccountId: input.externalAccountId ?? null,
        apiBaseUrl: input.apiBaseUrl ?? null
      },
      update: {
        provider: input.provider,
        status: input.status,
        ...(input.verifyToken !== undefined ? { verifyToken: input.verifyToken } : {}),
        ...(input.accessToken !== undefined ? { accessToken: input.accessToken } : {}),
        ...(input.externalAccountId !== undefined
          ? { externalAccountId: input.externalAccountId }
          : {}),
        ...(input.apiBaseUrl !== undefined ? { apiBaseUrl: input.apiBaseUrl } : {})
      }
    });
  }
}
