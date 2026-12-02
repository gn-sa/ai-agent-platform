import { randomUUID } from "node:crypto";
import type {
  ChannelConnection,
  ChannelConnectionRepository,
  ChannelType,
  UpsertChannelConnectionInput
} from "./channel.types.js";

export class InMemoryChannelRepository implements ChannelConnectionRepository {
  private readonly connectionsByKey = new Map<string, ChannelConnection>();

  private key(tenantId: string, channel: ChannelType): string {
    return `${tenantId}:${channel}`;
  }

  async listByTenant(tenantId: string): Promise<ChannelConnection[]> {
    const results: ChannelConnection[] = [];
    for (const conn of this.connectionsByKey.values()) {
      if (conn.tenantId === tenantId) {
        results.push(conn);
      }
    }
    return results.sort((a, b) => a.channel.localeCompare(b.channel));
  }

  async findByTenantAndChannel(
    tenantId: string,
    channel: ChannelType
  ): Promise<ChannelConnection | null> {
    return this.connectionsByKey.get(this.key(tenantId, channel)) ?? null;
  }

  async upsert(
    tenantId: string,
    channel: ChannelType,
    input: UpsertChannelConnectionInput
  ): Promise<ChannelConnection> {
    const k = this.key(tenantId, channel);
    const existing = this.connectionsByKey.get(k);
    const now = new Date();

    const record: ChannelConnection = {
      id: existing?.id ?? randomUUID(),
      tenantId,
      channel,
      provider: input.provider,
      status: input.status,
      verifyToken:
        input.verifyToken !== undefined
          ? input.verifyToken
          : (existing?.verifyToken ?? null),
      accessToken:
        input.accessToken !== undefined
          ? input.accessToken
          : (existing?.accessToken ?? null),
      externalAccountId:
        input.externalAccountId !== undefined
          ? input.externalAccountId
          : (existing?.externalAccountId ?? null),
      apiBaseUrl:
        input.apiBaseUrl !== undefined
          ? input.apiBaseUrl
          : (existing?.apiBaseUrl ?? null),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };

    this.connectionsByKey.set(k, record);
    return record;
  }
}
