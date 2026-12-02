import type { PrismaClient } from "../../generated/prisma/client.js";
import type {
  CalendarRepository,
  CalendarTokensInput,
  TenantCalendarIntegration,
  UpdateTenantCalendarInput
} from "./calendar.types.js";

export class PrismaCalendarRepository implements CalendarRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByTenantId(tenantId: string): Promise<TenantCalendarIntegration | null> {
    return this.prisma.tenantCalendarIntegration.findUnique({
      where: { tenantId }
    });
  }

  async upsertConfig(
    tenantId: string,
    input: UpdateTenantCalendarInput
  ): Promise<TenantCalendarIntegration> {
    const shouldClearTokens = input.status === "disconnected";

    return this.prisma.tenantCalendarIntegration.upsert({
      where: { tenantId },
      create: {
        tenantId,
        provider: "google",
        status: input.status ?? "disconnected",
        calendarId: input.calendarId ?? "primary",
        businessHoursStart: input.businessHoursStart ?? "09:00",
        businessHoursEnd: input.businessHoursEnd ?? "18:00",
        slotDurationMinutes: input.slotDurationMinutes ?? 30,
        timezone: input.timezone ?? "America/Sao_Paulo"
      },
      update: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.calendarId !== undefined ? { calendarId: input.calendarId } : {}),
        ...(input.businessHoursStart !== undefined
          ? { businessHoursStart: input.businessHoursStart }
          : {}),
        ...(input.businessHoursEnd !== undefined
          ? { businessHoursEnd: input.businessHoursEnd }
          : {}),
        ...(input.slotDurationMinutes !== undefined
          ? { slotDurationMinutes: input.slotDurationMinutes }
          : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(shouldClearTokens
          ? { refreshToken: null, accessToken: null, tokenExpiresAt: null }
          : {})
      }
    });
  }

  async saveTokens(
    tenantId: string,
    tokens: CalendarTokensInput
  ): Promise<TenantCalendarIntegration> {
    return this.prisma.tenantCalendarIntegration.upsert({
      where: { tenantId },
      create: {
        tenantId,
        provider: "google",
        status: "connected",
        refreshToken: tokens.refreshToken ?? null,
        accessToken: tokens.accessToken,
        tokenExpiresAt: tokens.tokenExpiresAt
      },
      update: {
        status: "connected",
        ...(tokens.refreshToken !== undefined
          ? { refreshToken: tokens.refreshToken }
          : {}),
        accessToken: tokens.accessToken,
        tokenExpiresAt: tokens.tokenExpiresAt
      }
    });
  }
}
