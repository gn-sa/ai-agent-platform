import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { TenantService } from "../tenants/tenant.service.js";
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

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function formatMinutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function zonedDateTimeToUtc(dateStr: string, timeStr: string, timeZone: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });

  const parts = formatter.formatToParts(new Date(utcGuess));
  const getPart = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  const zonedAsUtc = Date.UTC(
    getPart("year"),
    getPart("month") - 1,
    getPart("day"),
    getPart("hour") === 24 ? 0 : getPart("hour"),
    getPart("minute"),
    getPart("second")
  );

  const offsetMs = zonedAsUtc - utcGuess;
  return new Date(utcGuess - offsetMs);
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

  async checkAvailability(tenantId: string, date: string) {
    const record = await this.calendarRepository.findByTenantId(tenantId);
    if (!record || record.status !== "connected") {
      return {
        connected: false,
        date,
        availableSlots: [] as string[],
        message:
          "A agenda automática não está conectada. Encaminhe o atendimento para um humano sem inventar horários."
      };
    }

    try {
      const accessToken = await this.ensureValidAccessToken(record);
      const dayStartUtc = zonedDateTimeToUtc(
        date,
        record.businessHoursStart,
        record.timezone
      );
      const dayEndUtc = zonedDateTimeToUtc(
        date,
        record.businessHoursEnd,
        record.timezone
      );

      const busyIntervals = await this.googleClient.getFreeBusy({
        accessToken,
        calendarId: record.calendarId,
        timeMin: dayStartUtc.toISOString(),
        timeMax: dayEndUtc.toISOString(),
        timeZone: record.timezone
      });

      const startMin = parseTimeToMinutes(record.businessHoursStart);
      const endMin = parseTimeToMinutes(record.businessHoursEnd);
      const step = record.slotDurationMinutes;
      const availableSlots: string[] = [];

      for (let m = startMin; m + step <= endMin; m += step) {
        const slotTime = formatMinutesToTime(m);
        const slotStart = zonedDateTimeToUtc(date, slotTime, record.timezone).getTime();
        const slotEnd = slotStart + step * 60_000;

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
        connected: true,
        date,
        timezone: record.timezone,
        slotDurationMinutes: record.slotDurationMinutes,
        availableSlots
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Erro ao consultar Google Calendar";
      return {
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
      topic?: string;
    }
  ) {
    const record = await this.calendarRepository.findByTenantId(tenantId);
    if (!record || record.status !== "connected") {
      return {
        scheduled: false,
        connected: false,
        message:
          "A agenda automática não está conectada. Encaminhe para um atendente humano concluir o agendamento."
      };
    }

    try {
      const accessToken = await this.ensureValidAccessToken(record);
      const startUtc = zonedDateTimeToUtc(input.date, input.time, record.timezone);
      const endUtc = new Date(startUtc.getTime() + record.slotDurationMinutes * 60_000);

      const created = await this.googleClient.createMeetEvent({
        accessToken,
        calendarId: record.calendarId,
        startIso: startUtc.toISOString(),
        endIso: endUtc.toISOString(),
        timeZone: record.timezone,
        summary: input.topic ? `${input.topic} — ${input.attendeeName}` : `Reunião — ${input.attendeeName}`,
        description: `Agendado via atendimento virtual para ${input.attendeeName} (${input.attendeeEmail}).`,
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
        timezone: record.timezone,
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
