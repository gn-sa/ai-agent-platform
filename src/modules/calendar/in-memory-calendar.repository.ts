import { randomUUID } from "node:crypto";
import type {
  CalendarRepository,
  CalendarTokensInput,
  TenantCalendarIntegration,
  UpdateTenantCalendarInput
} from "./calendar.types.js";

export class InMemoryCalendarRepository implements CalendarRepository {
  private readonly byTenantId = new Map<string, TenantCalendarIntegration>();

  async findByTenantId(tenantId: string): Promise<TenantCalendarIntegration | null> {
    return this.byTenantId.get(tenantId) ?? null;
  }

  async upsertConfig(
    tenantId: string,
    input: UpdateTenantCalendarInput
  ): Promise<TenantCalendarIntegration> {
    const existing = this.byTenantId.get(tenantId);
    const now = new Date();
    const nextStatus = input.status ?? existing?.status ?? "disconnected";
    const shouldClearTokens = nextStatus === "disconnected";

    const record: TenantCalendarIntegration = {
      id: existing?.id ?? randomUUID(),
      tenantId,
      provider: existing?.provider ?? "google",
      status: nextStatus,
      calendarId: input.calendarId ?? existing?.calendarId ?? "primary",
      refreshToken: shouldClearTokens ? null : (existing?.refreshToken ?? null),
      accessToken: shouldClearTokens ? null : (existing?.accessToken ?? null),
      tokenExpiresAt: shouldClearTokens ? null : (existing?.tokenExpiresAt ?? null),
      businessHoursStart:
        input.businessHoursStart ?? existing?.businessHoursStart ?? "09:00",
      businessHoursEnd: input.businessHoursEnd ?? existing?.businessHoursEnd ?? "18:00",
      slotDurationMinutes:
        input.slotDurationMinutes ?? existing?.slotDurationMinutes ?? 30,
      timezone: input.timezone ?? existing?.timezone ?? "America/Sao_Paulo",
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };

    this.byTenantId.set(tenantId, record);
    return record;
  }

  async saveTokens(
    tenantId: string,
    tokens: CalendarTokensInput
  ): Promise<TenantCalendarIntegration> {
    const existing = this.byTenantId.get(tenantId);
    const now = new Date();

    const record: TenantCalendarIntegration = {
      id: existing?.id ?? randomUUID(),
      tenantId,
      provider: "google",
      status: "connected",
      calendarId: existing?.calendarId ?? "primary",
      refreshToken:
        tokens.refreshToken !== undefined
          ? tokens.refreshToken
          : (existing?.refreshToken ?? null),
      accessToken: tokens.accessToken,
      tokenExpiresAt: tokens.tokenExpiresAt,
      businessHoursStart: existing?.businessHoursStart ?? "09:00",
      businessHoursEnd: existing?.businessHoursEnd ?? "18:00",
      slotDurationMinutes: existing?.slotDurationMinutes ?? 30,
      timezone: existing?.timezone ?? "America/Sao_Paulo",
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };

    this.byTenantId.set(tenantId, record);
    return record;
  }
}
