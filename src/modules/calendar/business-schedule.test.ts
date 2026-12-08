import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { InMemoryTenantRepository } from "../tenants/in-memory-tenant.repository.js";
import { TenantService } from "../tenants/tenant.service.js";
import {
  DEFAULT_TENANT_SCHEDULE_CONFIG,
  validateBusinessSlot,
  type TenantScheduleConfig
} from "./business-schedule.js";
import { CalendarService } from "./calendar.service.js";
import type { GoogleCalendarClient } from "./calendar.types.js";
import { InMemoryCalendarRepository } from "./in-memory-calendar.repository.js";

function createCalendarServiceSetup(overrides?: Partial<GoogleCalendarClient>) {
  const tenantService = new TenantService(new InMemoryTenantRepository());
  const calendarRepo = new InMemoryCalendarRepository();

  const mockGoogleClient: GoogleCalendarClient = {
    exchangeCode: vi.fn().mockResolvedValue({
      accessToken: "acc-token",
      refreshToken: "ref-token",
      expiresInSeconds: 3600
    }),
    refreshAccessToken: vi.fn().mockResolvedValue({
      accessToken: "acc-token-2",
      expiresInSeconds: 3600
    }),
    getFreeBusy: vi.fn().mockResolvedValue([]),
    listEvents: vi.fn().mockResolvedValue([]),
    createMeetEvent: vi.fn().mockResolvedValue({
      eventId: "evt-1",
      hangoutLink: "https://meet.google.com/aaa-bbbb-ccc",
      htmlLink: "https://calendar.google.com/event?eid=1"
    }),
    ...overrides
  };

  const calendarService = new CalendarService(
    calendarRepo,
    tenantService,
    mockGoogleClient
  );

  return { tenantService, calendarRepo, mockGoogleClient, calendarService };
}

describe("validateBusinessSlot — regras determinísticas de expediente e feriados", () => {
  const baseConfig: TenantScheduleConfig = {
    ...DEFAULT_TENANT_SCHEDULE_CONFIG,
    lunchStart: "12:00",
    lunchEnd: "13:00",
    holidayState: "SP",
    customBlockedDates: ["2026-12-24"]
  };

  it("bloqueia sábado e domingo e sugere próxima segunda-feira", () => {
    const now = new Date("2026-12-04T12:00:00.000Z"); // sexta 09:00 BRT

    // Sábado 2026-12-05 10:00..10:30 BRT (13:00..13:30 UTC)
    const satResult = validateBusinessSlot(
      "2026-12-05T13:00:00.000Z",
      "2026-12-05T13:30:00.000Z",
      baseConfig,
      now
    );
    expect(satResult).toMatchObject({
      valid: false,
      reason: "NON_WORKING_DAY",
      suggestedNextBusinessDay: "2026-12-07"
    });

    // Domingo 2026-12-06 10:00..10:30 BRT (13:00..13:30 UTC)
    const sunResult = validateBusinessSlot(
      "2026-12-06T13:00:00.000Z",
      "2026-12-06T13:30:00.000Z",
      baseConfig,
      now
    );
    expect(sunResult).toMatchObject({
      valid: false,
      reason: "NON_WORKING_DAY",
      suggestedNextBusinessDay: "2026-12-07"
    });
  });

  it("bloqueia feriado nacional fixo (Natal 2026-12-25) e emenda fim de semana para segunda 2026-12-28", () => {
    const now = new Date("2026-12-20T12:00:00.000Z");
    const result = validateBusinessSlot(
      "2026-12-25T13:00:00.000Z",
      "2026-12-25T13:30:00.000Z",
      baseConfig,
      now
    );

    expect(result).toMatchObject({
      valid: false,
      reason: "HOLIDAY",
      holidayName: "Natal",
      suggestedNextBusinessDay: "2026-12-28"
    });
  });

  it("bloqueia feriados móveis (Sexta-Feira Santa, Corpus Christi, Carnaval) e Consciência Negra", () => {
    // Sexta-Feira Santa 2026-04-03
    const goodFriday = validateBusinessSlot(
      "2026-04-03T13:00:00.000Z",
      "2026-04-03T13:30:00.000Z",
      baseConfig,
      new Date("2026-04-01T12:00:00.000Z")
    );
    expect(goodFriday).toMatchObject({
      valid: false,
      reason: "HOLIDAY",
      suggestedNextBusinessDay: "2026-04-06"
    });

    // Corpus Christi 2026-06-04 (quinta-feira) -> próximo dia útil sexta 2026-06-05
    const corpusChristi = validateBusinessSlot(
      "2026-06-04T13:00:00.000Z",
      "2026-06-04T13:30:00.000Z",
      baseConfig,
      new Date("2026-06-01T12:00:00.000Z")
    );
    expect(corpusChristi).toMatchObject({
      valid: false,
      reason: "HOLIDAY",
      suggestedNextBusinessDay: "2026-06-05"
    });

    // Consciência Negra 2026-11-20 (sexta-feira) -> próximo dia útil segunda 2026-11-23
    const blackAwareness = validateBusinessSlot(
      "2026-11-20T13:00:00.000Z",
      "2026-11-20T13:30:00.000Z",
      baseConfig,
      new Date("2026-11-18T12:00:00.000Z")
    );
    expect(blackAwareness).toMatchObject({
      valid: false,
      reason: "HOLIDAY",
      suggestedNextBusinessDay: "2026-11-23"
    });
  });

  it("bloqueia feriado estadual de SP (2026-07-09) quando holidayState='SP', mas libera quando holidayState=null", () => {
    const now = new Date("2026-07-06T12:00:00.000Z");

    const spResult = validateBusinessSlot(
      "2026-07-09T13:00:00.000Z",
      "2026-07-09T13:30:00.000Z",
      { ...baseConfig, holidayState: "SP" },
      now
    );
    expect(spResult).toMatchObject({
      valid: false,
      reason: "HOLIDAY",
      holidayName: "Revolução Constitucionalista",
      suggestedNextBusinessDay: "2026-07-10"
    });

    const nationalOnlyResult = validateBusinessSlot(
      "2026-07-09T13:00:00.000Z",
      "2026-07-09T13:30:00.000Z",
      { ...baseConfig, holidayState: null },
      now
    );
    expect(nationalOnlyResult).toEqual({ valid: true });
  });

  it("bloqueia customBlockedDates e calcula próximo dia útil pulando feriado + fim de semana", () => {
    // 2026-12-24 (quinta) está em customBlockedDates, 2026-12-25 (sexta) é Natal, 26/27 fim de semana -> 2026-12-28
    const result = validateBusinessSlot(
      "2026-12-24T13:00:00.000Z",
      "2026-12-24T13:30:00.000Z",
      baseConfig,
      new Date("2026-12-20T12:00:00.000Z")
    );
    expect(result).toMatchObject({
      valid: false,
      reason: "CUSTOM_BLOCKED_DATE",
      suggestedNextBusinessDay: "2026-12-28"
    });
  });

  it("converte corretamente America/Sao_Paulo vs UTC (sexta 22h BRT = sábado 01h UTC não vira sábado)", () => {
    const now = new Date("2026-12-04T12:00:00.000Z");
    // 2026-12-05T01:00:00Z é 2026-12-04 22:00 em America/Sao_Paulo (sexta-feira!)
    const result = validateBusinessSlot(
      "2026-12-05T01:00:00.000Z",
      "2026-12-05T01:30:00.000Z",
      baseConfig,
      now
    );
    expect(result).toMatchObject({
      valid: false,
      reason: "OUTSIDE_WORKING_HOURS",
      suggestedNextBusinessDay: "2026-12-07"
    });
  });

  it("bloqueia horário de almoço e antecedência mínima", () => {
    const now = new Date("2026-12-07T14:30:00.000Z"); // 11:30 BRT

    // 12:00..12:30 BRT (15:00..15:30 UTC) -> erro de almoço
    const lunchResult = validateBusinessSlot(
      "2026-12-07T15:00:00.000Z",
      "2026-12-07T15:30:00.000Z",
      { ...baseConfig, minNoticeMinutes: 15 },
      now
    );
    expect(lunchResult).toMatchObject({
      valid: false,
      reason: "LUNCH_BREAK"
    });

    // 11:45 BRT (14:45 UTC) com minNoticeMinutes=60 -> MIN_NOTICE
    const noticeResult = validateBusinessSlot(
      "2026-12-07T14:45:00.000Z",
      "2026-12-07T15:15:00.000Z",
      baseConfig,
      now
    );
    expect(noticeResult).toMatchObject({
      valid: false,
      reason: "MIN_NOTICE"
    });
  });
});

describe("CalendarService — dupla trava e eventos de dia inteiro", () => {
  it("bloqueia scheduleMeetMeeting diretamente sem chamar createMeetEvent quando fora das regras", async () => {
    const { tenantService, calendarRepo, mockGoogleClient, calendarService } =
      createCalendarServiceSetup();
    const tenant = await tenantService.createTenant({
      name: "Clinica Teste",
      slug: "clinica-teste"
    });
    await calendarRepo.saveTokens(tenant.id, {
      accessToken: "acc",
      refreshToken: "ref",
      tokenExpiresAt: new Date(Date.now() + 3_600_000)
    });

    // Tentativa direta em feriado de Natal (2026-12-25)
    const result = await calendarService.scheduleMeetMeeting(
      tenant.id,
      {
        date: "2026-12-25",
        time: "10:00",
        attendeeName: "Maria",
        attendeeEmail: "maria@example.com",
        triageSummary: "Atendimento inicial sobre revisão contratual."
      },
      new Date("2026-12-20T12:00:00.000Z")
    );

    expect(result).toMatchObject({
      scheduled: false,
      error: "OUTSIDE_BUSINESS_HOURS",
      reason: "HOLIDAY",
      holidayName: "Natal",
      suggestedNextBusinessDay: "2026-12-28"
    });
    expect(mockGoogleClient.createMeetEvent).not.toHaveBeenCalled();
  });

  it("retorna available: false em checkAvailability sem chamar Google Calendar em fim de semana/feriado", async () => {
    const { tenantService, calendarRepo, mockGoogleClient, calendarService } =
      createCalendarServiceSetup();
    const tenant = await tenantService.createTenant({
      name: "Escritório",
      slug: "escritorio"
    });
    await calendarRepo.saveTokens(tenant.id, {
      accessToken: "acc",
      refreshToken: "ref",
      tokenExpiresAt: new Date(Date.now() + 3_600_000)
    });

    const avail = await calendarService.checkAvailability(
      tenant.id,
      "2026-12-05", // sábado
      new Date("2026-12-04T12:00:00.000Z")
    );

    expect(avail).toMatchObject({
      available: false,
      reason: "NON_WORKING_DAY",
      suggestedNextBusinessDay: "2026-12-07",
      availableSlots: []
    });
    expect(mockGoogleClient.getFreeBusy).not.toHaveBeenCalled();
  });

  it("trata evento de dia inteiro (start.date sem dateTime) com transparency !== 'transparent' como ocupado", async () => {
    const listEvents = vi.fn().mockResolvedValue([
      {
        id: "all-day-1",
        status: "confirmed",
        transparency: "opaque",
        start: { date: "2026-12-08" },
        end: { date: "2026-12-09" }
      }
    ]);

    const { tenantService, calendarRepo, calendarService } =
      createCalendarServiceSetup({ listEvents });
    const tenant = await tenantService.createTenant({
      name: "Empresa AllDay",
      slug: "empresa-allday"
    });
    await calendarRepo.saveTokens(tenant.id, {
      accessToken: "acc",
      refreshToken: "ref",
      tokenExpiresAt: new Date(Date.now() + 3_600_000)
    });

    const avail = await calendarService.checkAvailability(
      tenant.id,
      "2026-12-08",
      new Date("2026-12-07T12:00:00.000Z")
    );

    expect(avail).toMatchObject({
      available: false,
      connected: true,
      availableSlots: []
    });
  });

  it("permite horários quando evento de dia inteiro tem transparency === 'transparent'", async () => {
    const listEvents = vi.fn().mockResolvedValue([
      {
        id: "all-day-free",
        status: "confirmed",
        transparency: "transparent",
        start: { date: "2026-12-08" },
        end: { date: "2026-12-09" }
      }
    ]);

    const { tenantService, calendarRepo, calendarService } =
      createCalendarServiceSetup({ listEvents });
    const tenant = await tenantService.createTenant({
      name: "Empresa Transparent",
      slug: "empresa-transparent"
    });
    await calendarRepo.saveTokens(tenant.id, {
      accessToken: "acc",
      refreshToken: "ref",
      tokenExpiresAt: new Date(Date.now() + 3_600_000)
    });

    const avail = await calendarService.checkAvailability(
      tenant.id,
      "2026-12-08",
      new Date("2026-12-07T12:00:00.000Z")
    );

    expect(avail.available).toBe(true);
    expect(avail.availableSlots.length).toBeGreaterThan(0);
  });
});

describe("Admin API /api/admin/tenants/:tenantId/calendar/schedule", () => {
  it("lê, valida e atualiza scheduleConfig do tenant", async () => {
    const app = createApp({ adminApiKey: "admin-key-schedule" });
    try {
      const tenantRes = await app.inject({
        method: "POST",
        url: "/api/admin/tenants",
        headers: { "x-admin-api-key": "admin-key-schedule" },
        payload: { name: "Schedule Corp", slug: "schedule-corp" }
      });
      const tenantId = tenantRes.json().data.id as string;

      const getDefault = await app.inject({
        method: "GET",
        url: `/api/admin/tenants/${tenantId}/calendar/schedule`,
        headers: { "x-admin-api-key": "admin-key-schedule" }
      });
      expect(getDefault.statusCode).toBe(200);
      expect(getDefault.json().data).toMatchObject({
        timezone: "America/Sao_Paulo",
        workingDays: [1, 2, 3, 4, 5],
        holidayCountry: "BR",
        holidayState: "SP"
      });

      const invalidPut = await app.inject({
        method: "PUT",
        url: `/api/admin/tenants/${tenantId}/calendar/schedule`,
        headers: { "x-admin-api-key": "admin-key-schedule" },
        payload: {
          timezone: "America/Sao_Paulo",
          workingDays: [1, 2, 3],
          startTime: "18:00",
          endTime: "09:00",
          customBlockedDates: ["not-a-date"]
        }
      });
      expect(invalidPut.statusCode).toBe(400);

      const validPut = await app.inject({
        method: "PUT",
        url: `/api/admin/tenants/${tenantId}/calendar/schedule`,
        headers: { "x-admin-api-key": "admin-key-schedule" },
        payload: {
          timezone: "America/Sao_Paulo",
          workingDays: [1, 2, 3, 4],
          startTime: "08:30",
          endTime: "17:30",
          lunchStart: "12:00",
          lunchEnd: "13:00",
          holidayCountry: "BR",
          holidayState: "RJ",
          customBlockedDates: ["2026-12-30"],
          minNoticeMinutes: 120
        }
      });
      expect(validPut.statusCode).toBe(200);
      expect(validPut.json().data).toMatchObject({
        workingDays: [1, 2, 3, 4],
        startTime: "08:30",
        endTime: "17:30",
        lunchStart: "12:00",
        lunchEnd: "13:00",
        holidayState: "RJ",
        customBlockedDates: ["2026-12-30"],
        minNoticeMinutes: 120
      });
    } finally {
      await app.close();
    }
  });
});
