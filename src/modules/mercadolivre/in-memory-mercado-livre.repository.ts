import { randomUUID } from "node:crypto";
import type {
  MercadoLivreRepository,
  MercadoLivreTokensInput,
  TenantMercadoLivreIntegration,
  UpdateTenantMercadoLivreInput
} from "./mercado-livre.types.js";

export class InMemoryMercadoLivreRepository implements MercadoLivreRepository {
  private readonly byTenantId = new Map<string, TenantMercadoLivreIntegration>();

  async findByTenantId(
    tenantId: string
  ): Promise<TenantMercadoLivreIntegration | null> {
    return this.byTenantId.get(tenantId) ?? null;
  }

  async findActiveBySellerId(
    sellerId: string
  ): Promise<TenantMercadoLivreIntegration | null> {
    for (const record of this.byTenantId.values()) {
      if (record.sellerId === sellerId && record.status === "connected") {
        return record;
      }
    }
    return null;
  }

  async upsertConfig(
    tenantId: string,
    input: UpdateTenantMercadoLivreInput
  ): Promise<TenantMercadoLivreIntegration> {
    const existing = this.byTenantId.get(tenantId);
    const now = new Date();
    const nextStatus = input.status ?? existing?.status ?? "disconnected";
    const shouldClearTokens = nextStatus === "disconnected";

    const record: TenantMercadoLivreIntegration = {
      id: existing?.id ?? randomUUID(),
      tenantId,
      status: nextStatus,
      sellerId: shouldClearTokens ? null : (existing?.sellerId ?? null),
      sellerNickname: shouldClearTokens ? null : (existing?.sellerNickname ?? null),
      accessToken: shouldClearTokens ? null : (existing?.accessToken ?? null),
      refreshToken: shouldClearTokens ? null : (existing?.refreshToken ?? null),
      tokenExpiresAt: shouldClearTokens ? null : (existing?.tokenExpiresAt ?? null),
      autoReplyQuestions:
        input.autoReplyQuestions ?? existing?.autoReplyQuestions ?? true,
      autoReplyMessages:
        input.autoReplyMessages ?? existing?.autoReplyMessages ?? true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };

    this.byTenantId.set(tenantId, record);
    return record;
  }

  async saveTokens(
    tenantId: string,
    tokens: MercadoLivreTokensInput
  ): Promise<TenantMercadoLivreIntegration> {
    const existing = this.byTenantId.get(tenantId);
    const now = new Date();

    const record: TenantMercadoLivreIntegration = {
      id: existing?.id ?? randomUUID(),
      tenantId,
      status: "connected",
      sellerId:
        tokens.sellerId !== undefined
          ? tokens.sellerId
          : (existing?.sellerId ?? null),
      sellerNickname:
        tokens.sellerNickname !== undefined
          ? tokens.sellerNickname
          : (existing?.sellerNickname ?? null),
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenExpiresAt: tokens.tokenExpiresAt,
      autoReplyQuestions: existing?.autoReplyQuestions ?? true,
      autoReplyMessages: existing?.autoReplyMessages ?? true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };

    this.byTenantId.set(tenantId, record);
    return record;
  }
}
