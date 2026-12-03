export class CalendarOAuthNotConfiguredError extends Error {
  constructor(
    message = "Google Calendar OAuth credentials are not configured on the server"
  ) {
    super(message);
    this.name = "CalendarOAuthNotConfiguredError";
  }
}

export class CalendarOAuthStateError extends Error {
  constructor(message = "Invalid or expired OAuth state") {
    super(message);
    this.name = "CalendarOAuthStateError";
  }
}

export class CalendarConnectTokenError extends Error {
  constructor(message = "Invalid or expired calendar connect token") {
    super(message);
    this.name = "CalendarConnectTokenError";
  }
}
