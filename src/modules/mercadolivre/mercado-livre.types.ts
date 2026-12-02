export type MercadoLivreIntegrationStatus = "connected" | "disconnected";

export interface TenantMercadoLivreIntegration {
  id: string;
  tenantId: string;
  status: string;
  sellerId: string | null;
  sellerNickname: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
  autoReplyQuestions: boolean;
  autoReplyMessages: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicTenantMercadoLivreIntegration {
  tenantId: string;
  status: MercadoLivreIntegrationStatus;
  sellerId: string | null;
  sellerNickname: string | null;
  autoReplyQuestions: boolean;
  autoReplyMessages: boolean;
  oauthConfigured: boolean;
  updatedAt: Date | null;
}

export interface UpdateTenantMercadoLivreInput {
  status?: MercadoLivreIntegrationStatus | undefined;
  autoReplyQuestions?: boolean | undefined;
  autoReplyMessages?: boolean | undefined;
}

export interface MercadoLivreTokensInput {
  sellerId?: string | null | undefined;
  sellerNickname?: string | null | undefined;
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: Date;
}

export interface MercadoLivreRepository {
  findByTenantId(tenantId: string): Promise<TenantMercadoLivreIntegration | null>;
  findActiveBySellerId(sellerId: string): Promise<TenantMercadoLivreIntegration | null>;
  upsertConfig(
    tenantId: string,
    input: UpdateTenantMercadoLivreInput
  ): Promise<TenantMercadoLivreIntegration>;
  saveTokens(
    tenantId: string,
    tokens: MercadoLivreTokensInput
  ): Promise<TenantMercadoLivreIntegration>;
}

export interface MercadoLivreQuestion {
  id: string;
  text: string;
  status: string;
  itemId: string;
}

export interface MercadoLivreInboundPackMessage {
  senderId: string;
  text: string;
  packId: string;
}

export interface MercadoLivreClient {
  exchangeCode(code: string): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresInSeconds: number;
    userId: string;
  }>;
  refreshAccessToken(refreshToken: string): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresInSeconds: number;
  }>;
  getCurrentUser(accessToken: string): Promise<{
    id: string;
    nickname: string;
  }>;
  getQuestion(accessToken: string, questionId: string): Promise<MercadoLivreQuestion>;
  answerQuestion(accessToken: string, questionId: string, text: string): Promise<void>;
  getPackMessage?(
    accessToken: string,
    resourcePath: string
  ): Promise<MercadoLivreInboundPackMessage | null>;
  sendPackMessage?(
    accessToken: string,
    packId: string,
    sellerId: string,
    text: string
  ): Promise<void>;
}
