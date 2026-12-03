export interface PublicCalendarConnectStatus {
  tenantName: string;
  slug: string;
  connected: boolean;
  connectedEmail: string | null;
}

export class CalendarConnectApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "CalendarConnectApiError";
  }
}

function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

async function parseError(response: Response): Promise<CalendarConnectApiError> {
  let code = "HTTP_ERROR";
  let message = "Não foi possível validar o link de conexão.";

  try {
    const payload = (await response.json()) as {
      error?: { code?: string; message?: string };
    };
    if (typeof payload?.error?.code === "string") {
      code = payload.error.code;
    }
    if (typeof payload?.error?.message === "string") {
      message = payload.error.message;
    }
  } catch {
    // Ignore non-JSON error body
  }

  return new CalendarConnectApiError(response.status, code, message);
}

export async function getPublicCalendarConnectStatus(
  slug: string,
  token: string
): Promise<PublicCalendarConnectStatus> {
  const baseUrl = getApiBaseUrl();
  const response = await fetch(
    `${baseUrl}/api/public/calendar-connect/${encodeURIComponent(slug)}?token=${encodeURIComponent(token)}`,
    {
      method: "GET",
      headers: {
        "x-connect-token": token
      },
      cache: "no-store"
    }
  );

  if (!response.ok) {
    throw await parseError(response);
  }

  const payload = (await response.json()) as { data: PublicCalendarConnectStatus };
  return payload.data;
}

export async function createPublicCalendarOAuthUrl(
  slug: string,
  token: string
): Promise<string> {
  const baseUrl = getApiBaseUrl();
  const response = await fetch(
    `${baseUrl}/api/public/calendar-connect/${encodeURIComponent(slug)}/oauth-url`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-connect-token": token
      },
      body: JSON.stringify({})
    }
  );

  if (!response.ok) {
    throw await parseError(response);
  }

  const payload = (await response.json()) as { data: { url: string } };
  return payload.data.url;
}
