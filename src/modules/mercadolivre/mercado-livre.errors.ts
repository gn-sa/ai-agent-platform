export class MercadoLivreOAuthNotConfiguredError extends Error {
  constructor(
    message = "Mercado Livre OAuth credentials are not configured on the server"
  ) {
    super(message);
    this.name = "MercadoLivreOAuthNotConfiguredError";
  }
}

export class MercadoLivreOAuthStateError extends Error {
  constructor(message = "Invalid or expired Mercado Livre OAuth state") {
    super(message);
    this.name = "MercadoLivreOAuthStateError";
  }
}
