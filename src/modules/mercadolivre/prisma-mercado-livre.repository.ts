import type { PrismaClient } from "../../generated/prisma/client.js";
import type {
  MercadoLivreRepository,
  MercadoLivreTokensInput,
  TenantMercadoLivreIntegration,
  UpdateTenantMercadoLivreInput
} from "./mercado-livre.types.js";

export class PrismaMercadoLivreRepository implements MercadoLivreRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByTenantId(
    tenantId: string
  ): Promise<TenantMercadoLivreIntegration | null> {
    return this.prisma.tenantMercadoLivreIntegration.findUnique({
      where: { tenantId }
    });
  }

  async findActiveBySellerId(
    sellerId: string
  ): Promise<TenantMercadoLivreIntegration | null> {
    return this.prisma.tenantMercadoLivreIntegration.findFirst({
      where: {
        sellerId,
        status: "connected"
      }
    });
  }

  async upsertConfig(
    tenantId: string,
    input: UpdateTenantMercadoLivreInput
  ): Promise<TenantMercadoLivreIntegration> {
    const shouldClearTokens = input.status === "disconnected";

    return this.prisma.tenantMercadoLivreIntegration.upsert({
      where: { tenantId },
      create: {
        tenantId,
        status: input.status ?? "disconnected",
        autoReplyQuestions: input.autoReplyQuestions ?? true,
        autoReplyMessages: input.autoReplyMessages ?? true
      },
      update: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.autoReplyQuestions !== undefined
          ? { autoReplyQuestions: input.autoReplyQuestions }
          : {}),
        ...(input.autoReplyMessages !== undefined
          ? { autoReplyMessages: input.autoReplyMessages }
          : {}),
        ...(shouldClearTokens
          ? {
              sellerId: null,
              sellerNickname: null,
              accessToken: null,
              refreshToken: null,
              tokenExpiresAt: null
            }
          : {})
      }
    });
  }

  async saveTokens(
    tenantId: string,
    tokens: MercadoLivreTokensInput
  ): Promise<TenantMercadoLivreIntegration> {
    return this.prisma.tenantMercadoLivreIntegration.upsert({
      where: { tenantId },
      create: {
        tenantId,
        status: "connected",
        sellerId: tokens.sellerId ?? null,
        sellerNickname: tokens.sellerNickname ?? null,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: tokens.tokenExpiresAt
      },
      update: {
        status: "connected",
        ...(tokens.sellerId !== undefined ? { sellerId: tokens.sellerId } : {}),
        ...(tokens.sellerNickname !== undefined
          ? { sellerNickname: tokens.sellerNickname }
          : {}),
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: tokens.tokenExpiresAt
      }
    });
  }
}
