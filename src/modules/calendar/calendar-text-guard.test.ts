import { describe, expect, it, vi } from "vitest";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import { CalendarService } from "./calendar.service.js";
import type { GoogleCalendarClient } from "./calendar.types.js";
import { InMemoryCalendarRepository } from "./in-memory-calendar.repository.js";

describe("CalendarService — deterministic text confirmation guard", () => {
  async function setupCalendar() {
    const tenantService = new TenantService(new InMemoryTenantRepository());
    const tenant = await tenantService.createTenant({
      name: "Clínica Teste",
      slug: "clinica-teste"
    });

    const calendarRepo = new InMemoryCalendarRepository();
    await calendarRepo.saveTokens(tenant.id, {
      refreshToken: "refresh-123",
      accessToken: "access-123",
      tokenExpiresAt: new Date(Date.now() + 3600_000)
    });
    await calendarRepo.upsertConfig(tenant.id, {
      status: "connected",
      calendarId: "primary",
      businessHoursStart: "09:00",
      businessHoursEnd: "18:00",
      slotDurationMinutes: 30,
      timezone: "America/Sao_Paulo"
    });

    const createMeetEventMock = vi.fn(async () => ({
      eventId: "evt-123",
      hangoutLink: "https://meet.google.com/abc-defg-hij",
      htmlLink: "https://calendar.google.com/event?eid=123"
    }));

    const googleClient: GoogleCalendarClient = {
      exchangeCode: vi.fn(),
      refreshAccessToken: vi.fn(),
      getFreeBusy: vi.fn(async () => []),
      listEvents: vi.fn(async () => []),
      createMeetEvent: createMeetEventMock
    };

    const calendarService = new CalendarService(
      calendarRepo,
      tenantService,
      googleClient
    );

    return { tenant, calendarService, createMeetEventMock };
  }

  it("blocks scheduling with TRIAGE_SUMMARY_REQUIRED when triageSummary is missing or blank", async () => {
    const { tenant, calendarService, createMeetEventMock } = await setupCalendar();

    const result = await calendarService.scheduleMeetMeeting(
      tenant.id,
      {
        date: "2026-12-10",
        time: "10:00",
        attendeeName: "João Silva",
        attendeeEmail: "joao@example.com",
        triageSummary: "   "
      },
      new Date("2026-12-08T12:00:00Z")
    );

    expect(result).toMatchObject({
      scheduled: false,
      error: "TRIAGE_SUMMARY_REQUIRED"
    });
    expect(createMeetEventMock).not.toHaveBeenCalled();
  });

  it("blocks scheduling when name and email were provided only via audio", async () => {
    const { tenant, calendarService, createMeetEventMock } = await setupCalendar();

    const result = await calendarService.scheduleMeetMeeting(
      tenant.id,
      {
        date: "2026-12-10",
        time: "10:00",
        attendeeName: "João Silva",
        attendeeEmail: "joao@example.com",
        triageSummary: "Consulta inicial sobre contrato de locação comercial.",
        sessionMessages: [
          {
            role: "user",
            content: "Meu nome é João Silva e meu e-mail é joao@example.com",
            inputType: "audio"
          }
        ]
      },
      new Date("2026-12-08T12:00:00Z")
    );

    expect(result).toEqual({
      scheduled: false,
      error: "TEXT_CONFIRMATION_REQUIRED",
      message:
        "Por segurança, solicite que o cliente digite por escrito o nome completo e o e-mail antes de confirmar o agendamento."
    });
    expect(createMeetEventMock).not.toHaveBeenCalled();
  });

  it("blocks scheduling when only name is in text and email is only in audio", async () => {
    const { tenant, calendarService, createMeetEventMock } = await setupCalendar();

    const result = await calendarService.scheduleMeetMeeting(
      tenant.id,
      {
        date: "2026-12-10",
        time: "10:00",
        attendeeName: "Maria Oliveira",
        attendeeEmail: "maria@example.com",
        triageSummary: "Consulta sobre regularização de imóvel herdado.",
        sessionMessages: [
          {
            role: "user",
            content: "Meu email é maria@example.com",
            inputType: "audio"
          },
          {
            role: "user",
            content: "Maria Oliveira",
            inputType: "text"
          }
        ]
      },
      new Date("2026-12-08T12:00:00Z")
    );

    expect(result.scheduled).toBe(false);
    expect((result as { error?: string }).error).toBe("TEXT_CONFIRMATION_REQUIRED");
    expect(createMeetEventMock).not.toHaveBeenCalled();
  });

  it("allows scheduling immediately after user types name and email in text messages", async () => {
    const { tenant, calendarService, createMeetEventMock } = await setupCalendar();

    const result = await calendarService.scheduleMeetMeeting(
      tenant.id,
      {
        date: "2026-12-10",
        time: "10:00",
        attendeeName: "João Silva",
        attendeeEmail: "Joao@Example.com",
        triageSummary: "Caso trabalhista referente a horas extras não pagas em 2025.",
        channel: "whatsapp",
        contactPhoneOrId: "5511999998888",
        sessionMessages: [
          {
            role: "user",
            content: "Quero marcar para quinta às 10h",
            inputType: "audio"
          },
          {
            role: "user",
            content: "Joao Silva - joao@example.com",
            inputType: "text"
          }
        ]
      },
      new Date("2026-12-08T12:00:00Z")
    );

    expect(result).toMatchObject({
      scheduled: true,
      eventId: "evt-123",
      hangoutLink: "https://meet.google.com/abc-defg-hij"
    });
    expect(createMeetEventMock).toHaveBeenCalledTimes(1);
    expect(createMeetEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining(
          "Caso trabalhista referente a horas extras não pagas em 2025."
        )
      })
    );
    expect(createMeetEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining("5511999998888")
      })
    );
  });
});
