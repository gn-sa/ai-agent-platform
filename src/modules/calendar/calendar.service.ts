import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { TenantService } from "../tenants/tenant.service.js";
import {
  parseTimeToMinutes,
  resolveScheduleConfig,
  validateBusinessDay,
  validateBusinessSlot,
  zonedDateTimeToUtc,
  type TenantScheduleConfig
} from "./business-schedule.js";
import {
  signCalendarConnectToken,
  verifyCalendarConnectToken
} from "./calendar-connect-token.js";
import {
  CalendarOAuthNotConfiguredError,
  CalendarOAuthStateError
} from "./calendar.errors.js";
import type {
  CalendarIntegrationStatus,
  CalendarRepository,
  GoogleCalendarClient,
  PublicTenantCalendarIntegration,
  TenantCalendarIntegration,
  UpdateTenantCalendarInput
} from "./calendar.types.js";

export interface CalendarServiceConfig {
  clientId?: string | undefined;
  clientSecret?: string | undefined;
  redirectUri?: string | undefined;
  stateSecret?: string | undefined;
  adminFrontendUrl?: string | undefined;
}

const DEFAULT_CALENDAR_VALUES = {
  provider: "google",
  status: "disconnected" as CalendarIntegrationStatus,
  calendarId: "primary",
  businessHoursStart: "09:00",
  businessHoursEnd: "18:00",
  slotDurationMinutes: 30,
  timezone: "America/Sao_Paulo"
};

function formatMinutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function normalizeForComparison(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function hasTextConfirmationForAttendee(
  sessionMessages: Array<{ role: string; content: string; inputType?: string }>,
  attendeeName: string,
  attendeeEmail: string
): boolean {
  const textUserContents = sessionMessages
    .filter((msg) => msg.role === "user" && (msg.inputType ?? "text") === "text")
    .map((msg) => normalizeForComparison(msg.content));

  if (textUserContents.length === 0) {
    return false;
  }

  const normalizedEmail = attendeeEmail.trim().toLowerCase();
  const hasEmailInText = textUserContents.some((content) =>
    content.includes(normalizedEmail)
  );
  if (!hasEmailInText) {
    return false;
  }

  const nameTokens = normalizeForComparison(attendeeName)
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);

  if (nameTokens.length === 0) {
    return true;
  }

  return nameTokens.some((token) =>
    textUserContents.some((content) => content.includes(token))
  );
}

export class CalendarService {
  private readonly stateSecret: string;
  private readonly adminFrontendUrl: string;

  constructor(
    private readonly calendarRepository: CalendarRepository,
    private readonly tenantService: TenantService,
    private readonly googleClient: GoogleCalendarClient,
    private readonly config: CalendarServiceConfig = {}
  ) {
    this.stateSecret = createHash("sha256")
      .update(`calendar-oauth-state:${config.stateSecret ?? "dev-fallback-secret"}`)
      .digest("hex");
    this.adminFrontendUrl = (config.adminFrontendUrl ?? "http://localhost:3001").replace(
      /\/+$/,
      ""
    );
  }

  isOAuthConfigured(): boolean {
    return Boolean(
      this.config.clientId?.trim() &&
        this.config.clientSecret?.trim() &&
        this.config.redirectUri?.trim()
    );
  }

  private toPublic(
    tenantId: string,
    record: TenantCalendarIntegration | null
  ): PublicTenantCalendarIntegration {
    return {
      tenantId,
      provider: record?.provider ?? DEFAULT_CALENDAR_VALUES.provider,
      status:
        record?.status === "connected"
          ? "connected"
          : DEFAULT_CALENDAR_VALUES.status,
      calendarId: record?.calendarId ?? DEFAULT_CALENDAR_VALUES.calendarId,
      businessHoursStart:
        record?.businessHoursStart ?? DEFAULT_CALENDAR_VALUES.businessHoursStart,
      businessHoursEnd:
        record?.businessHoursEnd ?? DEFAULT_CALENDAR_VALUES.businessHoursEnd,
      slotDurationMinutes:
        record?.slotDurationMinutes ?? DEFAULT_CALENDAR_VALUES.slotDurationMinutes,
      timezone: record?.timezone ?? DEFAULT_CALENDAR_VALUES.timezone,
      oauthConfigured: this.isOAuthConfigured(),
      updatedAt: record?.updatedAt ?? null
    };
  }

  async getTenantCalendar(tenantId: string): Promise<PublicTenantCalendarIntegration> {
    await this.tenantService.getById(tenantId);
    const record = await this.calendarRepository.findByTenantId(tenantId);
    return this.toPublic(tenantId, record);
  }

  async updateTenantCalendar(
    tenantId: string,
    input: UpdateTenantCalendarInput
  ): Promise<PublicTenantCalendarIntegration> {
    await this.tenantService.getById(tenantId);
    const updated = await this.calendarRepository.upsertConfig(tenantId, input);
    return this.toPublic(tenantId, updated);
  }

  private async getEffectiveScheduleConfig(
    tenantId: string,
    record: TenantCalendarIntegration | null
  ): Promise<TenantScheduleConfig> {
    const tenant = await this.tenantService.getById(tenantId);
    return resolveScheduleConfig(
      tenant.scheduleConfig ?? null,
      record
        ? {
            timezone: record.timezone,
            startTime: record.businessHoursStart,
            endTime: record.businessHoursEnd
          }
        : null
    );
  }

  async getTenantScheduleConfig(tenantId: string): Promise<TenantScheduleConfig> {
    const record = await this.calendarRepository.findByTenantId(tenantId);
    return this.getEffectiveScheduleConfig(tenantId, record);
  }

  async updateTenantScheduleConfig(
    tenantId: string,
    input: TenantScheduleConfig
  ): Promise<TenantScheduleConfig> {
    const saved = await this.tenantService.updateScheduleConfig(tenantId, input);
    await this.calendarRepository.upsertConfig(tenantId, {
      timezone: saved.timezone,
      businessHoursStart: saved.startTime,
      businessHoursEnd: saved.endTime
    });
    return saved;
  }

  private signState(params: {
    tenantId: string;
    source?: "admin" | "client_portal";
    slug?: string;
    connectToken?: string;
  }): string {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + 600; // 10 min
    const encoded = Buffer.from(
      JSON.stringify({
        tenantId: params.tenantId,
        source: params.source ?? "admin",
        ...(params.slug ? { slug: params.slug } : {}),
        ...(params.connectToken ? { connectToken: params.connectToken } : {}),
        iat,
        exp
      }),
      "utf8"
    ).toString("base64url");
    const sig = createHmac("sha256", this.stateSecret)
      .update(encoded)
      .digest("base64url");
    return `${encoded}.${sig}`;
  }

  private verifyState(state: string): {
    tenantId: string;
    source: "admin" | "client_portal";
    slug?: string;
    connectToken?: string;
  } {
    const parts = state.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new CalendarOAuthStateError();
    }

    const [encoded, providedSig] = parts;
    const expectedSig = createHmac("sha256", this.stateSecret)
      .update(encoded)
      .digest("base64url");

    const bufA = Buffer.from(providedSig, "utf8");
    const bufB = Buffer.from(expectedSig, "utf8");
    if (bufA.length !== bufB.length || !timingSafeEqual(bufA, bufB)) {
      throw new CalendarOAuthStateError();
    }

    try {
      const payload = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8")
      ) as {
        tenantId?: string;
        exp?: number;
        source?: string;
        slug?: string;
        connectToken?: string;
      };

      const now = Math.floor(Date.now() / 1000);
      if (!payload.tenantId || typeof payload.exp !== "number" || payload.exp <= now) {
        throw new CalendarOAuthStateError();
      }
      return {
        tenantId: payload.tenantId,
        source: payload.source === "client_portal" ? "client_portal" : "admin",
        ...(typeof payload.slug === "string" ? { slug: payload.slug } : {}),
        ...(typeof payload.connectToken === "string"
          ? { connectToken: payload.connectToken }
          : {})
      };
    } catch {
      throw new CalendarOAuthStateError();
    }
  }

  private buildGoogleOAuthUrl(state: string): string {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", this.config.clientId!.trim());
    url.searchParams.set("redirect_uri", this.config.redirectUri!.trim());
    url.searchParams.set("response_type", "code");
    url.searchParams.set(
      "scope",
      "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly"
    );
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("state", state);

    return url.toString();
  }

  async getOAuthConnectUrl(tenantId: string): Promise<string> {
    await this.tenantService.getById(tenantId);

    if (!this.isOAuthConfigured()) {
      throw new CalendarOAuthNotConfiguredError();
    }

    const state = this.signState({ tenantId, source: "admin" });
    return this.buildGoogleOAuthUrl(state);
  }

  async createClientConnectLink(
    tenantId: string
  ): Promise<{ url: string; expiresAt: string }> {
    const tenant = await this.tenantService.getById(tenantId);
    const { token, expiresAt } = signCalendarConnectToken({
      tenantId: tenant.id,
      slug: tenant.slug,
      secret: this.stateSecret
    });

    const url = `${this.adminFrontendUrl}/conectar/${encodeURIComponent(tenant.slug)}?token=${encodeURIComponent(token)}`;
    return {
      url,
      expiresAt: expiresAt.toISOString()
    };
  }

  async getPublicCalendarConnectStatus(
    slug: string,
    token: string
  ): Promise<{
    tenantName: string;
    slug: string;
    connected: boolean;
    connectedEmail: string | null;
  }> {
    const verified = verifyCalendarConnectToken(token, slug, this.stateSecret);
    const tenant = await this.tenantService.getById(verified.tenantId);
    const record = await this.calendarRepository.findByTenantId(tenant.id);

    return {
      tenantName: tenant.name,
      slug: tenant.slug,
      connected: record?.status === "connected",
      connectedEmail: null
    };
  }

  async getPublicOAuthConnectUrl(slug: string, token: string): Promise<string> {
    const verified = verifyCalendarConnectToken(token, slug, this.stateSecret);
    await this.tenantService.getById(verified.tenantId);

    if (!this.isOAuthConfigured()) {
      throw new CalendarOAuthNotConfiguredError();
    }

    const state = this.signState({
      tenantId: verified.tenantId,
      source: "client_portal",
      slug: verified.slug,
      connectToken: token
    });
    return this.buildGoogleOAuthUrl(state);
  }

  async handleOAuthCallback(
    code: string,
    state: string,
    oauthError?: string
  ): Promise<{ tenantId: string; redirectUrl: string }> {
    const parsedState = this.verifyState(state);
    const tenantId = parsedState.tenantId;
    await this.tenantService.getById(tenantId);

    const isClientPortal =
      parsedState.source === "client_portal" &&
      Boolean(parsedState.slug) &&
      Boolean(parsedState.connectToken);

    const clientPortalBase = isClientPortal
      ? `${this.adminFrontendUrl}/conectar/${encodeURIComponent(parsedState.slug!)}?token=${encodeURIComponent(parsedState.connectToken!)}`
      : null;

    if (oauthError || !code) {
      if (clientPortalBase) {
        return {
          tenantId,
          redirectUrl: `${clientPortalBase}&status=error`
        };
      }
      throw new CalendarOAuthStateError("Missing OAuth code");
    }

    try {
      const tokens = await this.googleClient.exchangeCode(code);
      const expiresAt = new Date(Date.now() + tokens.expiresInSeconds * 1000);

      await this.calendarRepository.saveTokens(tenantId, {
        accessToken: tokens.accessToken,
        ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
        tokenExpiresAt: expiresAt
      });

      return {
        tenantId,
        redirectUrl: clientPortalBase
          ? `${clientPortalBase}&status=connected`
          : `${this.adminFrontendUrl}/admin/tenants/${encodeURIComponent(tenantId)}?calendar=connected`
      };
    } catch (error) {
      if (clientPortalBase) {
        return {
          tenantId,
          redirectUrl: `${clientPortalBase}&status=error`
        };
      }
      throw error;
    }
  }

  private async ensureValidAccessToken(
    record: TenantCalendarIntegration
  ): Promise<string> {
    const nowPlusBuffer = Date.now() + 60_000;
    if (
      record.accessToken &&
      record.tokenExpiresAt &&
      record.tokenExpiresAt.getTime() > nowPlusBuffer
    ) {
      return record.accessToken;
    }

    if (!record.refreshToken) {
      throw new Error("Google Calendar refresh token is missing");
    }

    const refreshed = await this.googleClient.refreshAccessToken(record.refreshToken);
    const expiresAt = new Date(Date.now() + refreshed.expiresInSeconds * 1000);
    await this.calendarRepository.saveTokens(record.tenantId, {
      accessToken: refreshed.accessToken,
      tokenExpiresAt: expiresAt
    });

    return refreshed.accessToken;
  }

  async checkAvailability(tenantId: string, date: string, now: Date = new Date()) {
    const record = await this.calendarRepository.findByTenantId(tenantId);
    if (!record || record.status !== "connected") {
      return {
        available: false,
        connected: false,
        date,
        availableSlots: [] as string[],
        message:
          "A agenda automática não está conectada. Encaminhe o atendimento para um humano sem inventar horários."
      };
    }

    const scheduleConfig = await this.getEffectiveScheduleConfig(tenantId, record);
    const dayValidation = validateBusinessDay(date, scheduleConfig, now);
    if (!dayValidation.valid) {
      return {
        available: false,
        connected: true,
        date,
        availableSlots: [] as string[],
        reason: dayValidation.reason,
        ...(dayValidation.holidayName ? { holidayName: dayValidation.holidayName } : {}),
        message: dayValidation.message,
        suggestedNextBusinessDay: dayValidation.suggestedNextBusinessDay
      };
    }

    try {
      const accessToken = await this.ensureValidAccessToken(record);
      const dayStartUtc = zonedDateTimeToUtc(
        date,
        scheduleConfig.startTime,
        scheduleConfig.timezone
      );
      const dayEndUtc = zonedDateTimeToUtc(
        date,
        scheduleConfig.endTime,
        scheduleConfig.timezone
      );

      const calendarId = record.calendarId?.trim() || "primary";
      const [busyIntervals, events] = await Promise.all([
        this.googleClient.getFreeBusy({
          accessToken,
          calendarId,
          timeMin: dayStartUtc.toISOString(),
          timeMax: dayEndUtc.toISOString(),
          timeZone: scheduleConfig.timezone
        }),
        this.googleClient.listEvents
          ? this.googleClient.listEvents({
              accessToken,
              calendarId,
              timeMin: dayStartUtc.toISOString(),
              timeMax: dayEndUtc.toISOString(),
              timeZone: scheduleConfig.timezone
            })
          : Promise.resolve([])
      ]);

      const hasAllDayBusyEvent = events.some((event) => {
        if (event.status === "cancelled" || event.transparency === "transparent") {
          return false;
        }
        const startDate = event.start?.date;
        if (!startDate || event.start?.dateTime) {
          return false;
        }
        const endDate = event.end?.date;
        return startDate <= date && (!endDate || date < endDate);
      });

      if (hasAllDayBusyEvent) {
        return {
          available: false,
          connected: true,
          date,
          timezone: scheduleConfig.timezone,
          slotDurationMinutes: record.slotDurationMinutes,
          availableSlots: [] as string[],
          message: "A agenda está totalmente ocupada nesta data."
        };
      }

      const startMin = parseTimeToMinutes(scheduleConfig.startTime);
      const endMin = parseTimeToMinutes(scheduleConfig.endTime);
      const step = record.slotDurationMinutes;
      const availableSlots: string[] = [];

      for (let m = startMin; m + step <= endMin; m += step) {
        const slotTime = formatMinutesToTime(m);
        const slotStartUtc = zonedDateTimeToUtc(
          date,
          slotTime,
          scheduleConfig.timezone
        );
        const slotStart = slotStartUtc.getTime();
        const slotEnd = slotStart + step * 60_000;
        const slotEndUtc = new Date(slotEnd);

        const slotValidation = validateBusinessSlot(
          slotStartUtc.toISOString(),
          slotEndUtc.toISOString(),
          scheduleConfig,
          now
        );
        if (!slotValidation.valid) {
          continue;
        }

        const overlaps = busyIntervals.some((busy) => {
          const bStart = new Date(busy.start).getTime();
          const bEnd = new Date(busy.end).getTime();
          return slotStart < bEnd && slotEnd > bStart;
        });

        if (!overlaps) {
          availableSlots.push(slotTime);
        }
      }

      return {
        available: availableSlots.length > 0,
        connected: true,
        date,
        timezone: scheduleConfig.timezone,
        slotDurationMinutes: record.slotDurationMinutes,
        availableSlots
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Erro ao consultar Google Calendar";
      return {
        available: false,
        connected: false,
        date,
        availableSlots: [] as string[],
        error: errorMessage,
        message:
          "Falha ao consultar horários no Google Calendar. Não invente horários disponíveis; encaminhe para a equipe."
      };
    }
  }

  async scheduleMeetMeeting(
    tenantId: string,
    input: {
      date: string;
      time: string;
      attendeeName: string;
      attendeeEmail: string;
      triageSummary?: string;
      topic?: string;
      channel?: string;
      contactPhoneOrId?: string;
      sessionMessages?: Array<{
        role: string;
        content: string;
        inputType?: string;
      }>;
    },
    now: Date = new Date()
  ) {
    const triageSummary = input.triageSummary?.trim() ?? "";
    if (triageSummary.length === 0) {
      return {
        scheduled: false,
        error: "TRIAGE_SUMMARY_REQUIRED" as const,
        message:
          "Antes de agendar a reunião, colete e informe um resumo objetivo da demanda do cliente no campo triageSummary."
      };
    }

    if (
      input.sessionMessages !== undefined &&
      !hasTextConfirmationForAttendee(
        input.sessionMessages,
        input.attendeeName,
        input.attendeeEmail
      )
    ) {
      return {
        scheduled: false,
        error: "TEXT_CONFIRMATION_REQUIRED" as const,
        message:
          "Por segurança, solicite que o cliente digite por escrito o nome completo e o e-mail antes de confirmar o agendamento."
      };
    }

    const record = await this.calendarRepository.findByTenantId(tenantId);
    if (!record || record.status !== "connected") {
      return {
        scheduled: false,
        connected: false,
        message:
          "A agenda automática não está conectada. Encaminhe para um atendente humano concluir o agendamento."
      };
    }

    const scheduleConfig = await this.getEffectiveScheduleConfig(tenantId, record);
    const startUtc = zonedDateTimeToUtc(
      input.date,
      input.time,
      scheduleConfig.timezone
    );
    const endUtc = new Date(startUtc.getTime() + record.slotDurationMinutes * 60_000);

    const validation = validateBusinessSlot(
      startUtc.toISOString(),
      endUtc.toISOString(),
      scheduleConfig,
      now
    );

    if (!validation.valid) {
      return {
        scheduled: false,
        error: "OUTSIDE_BUSINESS_HOURS" as const,
        reason: validation.reason,
        ...(validation.holidayName ? { holidayName: validation.holidayName } : {}),
        suggestedNextBusinessDay: validation.suggestedNextBusinessDay,
        message: validation.message
      };
    }

    try {
      const accessToken = await this.ensureValidAccessToken(record);

      const descriptionLines = [
        `Cliente: ${input.attendeeName} (${input.attendeeEmail})`,
        ...(input.contactPhoneOrId ? [`Telefone/Contato: ${input.contactPhoneOrId}`] : []),
        ...(input.channel ? [`Canal: ${input.channel}`] : []),
        "",
        "Resumo da triagem:",
        triageSummary
      ];

      const created = await this.googleClient.createMeetEvent({
        accessToken,
        calendarId: record.calendarId?.trim() || "primary",
        startIso: startUtc.toISOString(),
        endIso: endUtc.toISOString(),
        timeZone: scheduleConfig.timezone,
        summary: input.topic ? `${input.topic} — ${input.attendeeName}` : `Reunião — ${input.attendeeName}`,
        description: descriptionLines.join("\n"),
        attendeeEmail: input.attendeeEmail,
        attendeeName: input.attendeeName
      });

      if (!created.hangoutLink) {
        return {
          scheduled: false,
          connected: true,
          eventId: created.eventId,
          error: "Google Calendar did not return a Google Meet link (hangoutLink)",
          message:
            "O Google Calendar não retornou um link do Google Meet. Não invente nenhum link meet.google.com; encaminhe o atendimento para a equipe."
        };
      }

      return {
        scheduled: true,
        eventId: created.eventId,
        date: input.date,
        time: input.time,
        timezone: scheduleConfig.timezone,
        hangoutLink: created.hangoutLink,
        htmlLink: created.htmlLink
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Erro ao criar evento no Google Calendar";
      return {
        scheduled: false,
        connected: false,
        error: errorMessage,
        message:
          "Falha ao criar o evento no Google Calendar. Não confirme o agendamento nem invente um link do Google Meet; encaminhe para a equipe."
      };
    }
  }
}
