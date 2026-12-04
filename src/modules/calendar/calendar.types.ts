export type CalendarIntegrationStatus = "connected" | "disconnected";

export interface TenantCalendarIntegration {
  id: string;
  tenantId: string;
  provider: string;
  status: string;
  calendarId: string;
  refreshToken: string | null;
  accessToken: string | null;
  tokenExpiresAt: Date | null;
  businessHoursStart: string;
  businessHoursEnd: string;
  slotDurationMinutes: number;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicTenantCalendarIntegration {
  tenantId: string;
  provider: string;
  status: CalendarIntegrationStatus;
  calendarId: string;
  businessHoursStart: string;
  businessHoursEnd: string;
  slotDurationMinutes: number;
  timezone: string;
  oauthConfigured: boolean;
  updatedAt: Date | null;
}

export interface UpdateTenantCalendarInput {
  status?: CalendarIntegrationStatus | undefined;
  calendarId?: string | undefined;
  businessHoursStart?: string | undefined;
  businessHoursEnd?: string | undefined;
  slotDurationMinutes?: number | undefined;
  timezone?: string | undefined;
}

export interface CalendarTokensInput {
  refreshToken?: string | null | undefined;
  accessToken: string;
  tokenExpiresAt: Date;
}

export interface CalendarRepository {
  findByTenantId(tenantId: string): Promise<TenantCalendarIntegration | null>;
  upsertConfig(
    tenantId: string,
    input: UpdateTenantCalendarInput
  ): Promise<TenantCalendarIntegration>;
  saveTokens(
    tenantId: string,
    tokens: CalendarTokensInput
  ): Promise<TenantCalendarIntegration>;
}

export interface GoogleCalendarBusyInterval {
  start: string;
  end: string;
}

export interface GoogleCalendarEventItem {
  id?: string | undefined;
  status?: string | undefined;
  transparency?: string | undefined;
  start?: {
    date?: string | undefined;
    dateTime?: string | undefined;
  } | undefined;
  end?: {
    date?: string | undefined;
    dateTime?: string | undefined;
  } | undefined;
}

export interface GoogleCalendarClient {
  exchangeCode(code: string): Promise<{
    accessToken: string;
    refreshToken?: string;
    expiresInSeconds: number;
  }>;
  refreshAccessToken(refreshToken: string): Promise<{
    accessToken: string;
    expiresInSeconds: number;
  }>;
  getFreeBusy(params: {
    accessToken: string;
    calendarId: string;
    timeMin: string;
    timeMax: string;
    timeZone: string;
  }): Promise<GoogleCalendarBusyInterval[]>;
  listEvents?(params: {
    accessToken: string;
    calendarId: string;
    timeMin: string;
    timeMax: string;
    timeZone: string;
  }): Promise<GoogleCalendarEventItem[]>;
  createMeetEvent(params: {
    accessToken: string;
    calendarId: string;
    startIso: string;
    endIso: string;
    timeZone: string;
    summary: string;
    description?: string;
    attendeeEmail: string;
    attendeeName: string;
  }): Promise<{
    eventId: string;
    hangoutLink: string | null;
    htmlLink: string | null;
  }>;
}
