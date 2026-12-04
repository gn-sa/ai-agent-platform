import type {
  GoogleCalendarBusyInterval,
  GoogleCalendarClient,
  GoogleCalendarEventItem
} from "./calendar.types.js";

export interface GoogleOAuthConfig {
  clientId?: string | undefined;
  clientSecret?: string | undefined;
  redirectUri?: string | undefined;
}

export class FetchGoogleCalendarClient implements GoogleCalendarClient {
  constructor(private readonly config: GoogleOAuthConfig) {}

  async exchangeCode(code: string) {
    const body = new URLSearchParams({
      code,
      client_id: this.config.clientId ?? "",
      client_secret: this.config.clientSecret ?? "",
      redirect_uri: this.config.redirectUri ?? "",
      grant_type: "authorization_code"
    });

    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });

    if (!response.ok) {
      throw new Error(`Google OAuth token exchange failed with status ${response.status}`);
    }

    const data = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    return {
      accessToken: data.access_token,
      ...(data.refresh_token ? { refreshToken: data.refresh_token } : {}),
      expiresInSeconds: data.expires_in ?? 3600
    };
  }

  async refreshAccessToken(refreshToken: string) {
    const body = new URLSearchParams({
      refresh_token: refreshToken,
      client_id: this.config.clientId ?? "",
      client_secret: this.config.clientSecret ?? "",
      grant_type: "refresh_token"
    });

    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });

    if (!response.ok) {
      throw new Error(`Google OAuth refresh failed with status ${response.status}`);
    }

    const data = (await response.json()) as {
      access_token: string;
      expires_in?: number;
    };

    return {
      accessToken: data.access_token,
      expiresInSeconds: data.expires_in ?? 3600
    };
  }

  async getFreeBusy(params: {
    accessToken: string;
    calendarId: string;
    timeMin: string;
    timeMax: string;
    timeZone: string;
  }): Promise<GoogleCalendarBusyInterval[]> {
    const response = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        timeMin: params.timeMin,
        timeMax: params.timeMax,
        timeZone: params.timeZone,
        items: [{ id: params.calendarId }]
      })
    });

    if (!response.ok) {
      throw new Error(`Google Calendar freeBusy failed with status ${response.status}`);
    }

    const data = (await response.json()) as {
      calendars?: Record<string, { busy?: GoogleCalendarBusyInterval[] }>;
    };

    return data.calendars?.[params.calendarId]?.busy ?? [];
  }

  async listEvents(params: {
    accessToken: string;
    calendarId: string;
    timeMin: string;
    timeMax: string;
    timeZone: string;
  }): Promise<GoogleCalendarEventItem[]> {
    const url = new URL(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(params.calendarId)}/events`
    );
    url.searchParams.set("timeMin", params.timeMin);
    url.searchParams.set("timeMax", params.timeMax);
    url.searchParams.set("timeZone", params.timeZone);
    url.searchParams.set("singleEvents", "true");

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${params.accessToken}`
      }
    });

    if (!response.ok) {
      throw new Error(`Google Calendar events.list failed with status ${response.status}`);
    }

    const data = (await response.json()) as {
      items?: GoogleCalendarEventItem[];
    };

    return data.items ?? [];
  }

  async createMeetEvent(params: {
    accessToken: string;
    calendarId: string;
    startIso: string;
    endIso: string;
    timeZone: string;
    summary: string;
    description?: string;
    attendeeEmail: string;
    attendeeName: string;
  }) {
    const url = new URL(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(params.calendarId)}/events`
    );
    url.searchParams.set("conferenceDataVersion", "1");
    url.searchParams.set("sendUpdates", "all");

    const response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        summary: params.summary,
        ...(params.description ? { description: params.description } : {}),
        start: {
          dateTime: params.startIso,
          timeZone: params.timeZone
        },
        end: {
          dateTime: params.endIso,
          timeZone: params.timeZone
        },
        attendees: [
          {
            email: params.attendeeEmail,
            displayName: params.attendeeName
          }
        ],
        conferenceData: {
          createRequest: {
            requestId: `meet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            conferenceSolutionKey: {
              type: "hangoutsMeet"
            }
          }
        }
      })
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      throw new Error(
        `Google Calendar createEvent failed with status ${response.status}${errorBody ? `: ${errorBody}` : ""}`
      );
    }

    const data = (await response.json()) as {
      id: string;
      hangoutLink?: string;
      htmlLink?: string;
      conferenceData?: {
        entryPoints?: Array<{
          entryPointType?: string;
          uri?: string;
        }>;
      };
    };

    const videoEntryPointUri = data.conferenceData?.entryPoints?.find(
      (entryPoint) => entryPoint.entryPointType === "video" && entryPoint.uri
    )?.uri;

    return {
      eventId: data.id,
      hangoutLink: data.hangoutLink ?? videoEntryPointUri ?? null,
      htmlLink: data.htmlLink ?? null
    };
  }
}
