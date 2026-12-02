export class WebhookForbiddenError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "WebhookForbiddenError";
  }
}
