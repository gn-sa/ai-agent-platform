export type ChannelType = "whatsapp" | "instagram" | "telegram";
export type ChannelProvider = "meta" | "evolution" | "telegram";
export type ChannelStatus = "active" | "inactive";

export interface ChannelConnection {
  id: string;
  tenantId: string;
  channel: string;
  provider: string;
  status: string;
  verifyToken: string | null;
  accessToken: string | null;
  externalAccountId: string | null;
  apiBaseUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicChannelConnection {
  id: string;
  tenantId: string;
  channel: string;
  provider: string;
  status: string;
  verifyToken: string | null;
  hasAccessToken: boolean;
  externalAccountId: string | null;
  apiBaseUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertChannelConnectionInput {
  provider: ChannelProvider;
  status: ChannelStatus;
  verifyToken?: string | null | undefined;
  accessToken?: string | null | undefined;
  externalAccountId?: string | null | undefined;
  apiBaseUrl?: string | null | undefined;
}

export interface NormalizedInboundMessage {
  externalSenderId: string;
  text: string;
  externalMessageId?: string | undefined;
}

export interface ChannelConnectionRepository {
  listByTenant(tenantId: string): Promise<ChannelConnection[]>;
  findByTenantAndChannel(
    tenantId: string,
    channel: ChannelType
  ): Promise<ChannelConnection | null>;
  upsert(
    tenantId: string,
    channel: ChannelType,
    input: UpsertChannelConnectionInput
  ): Promise<ChannelConnection>;
}

export interface ChannelOutboundDispatcher {
  sendText(params: {
    connection: ChannelConnection;
    externalSenderId: string;
    text: string;
  }): Promise<void>;
}
