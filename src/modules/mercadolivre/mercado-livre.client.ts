import type {
  MercadoLivreClient,
  MercadoLivreInboundPackMessage,
  MercadoLivreQuestion
} from "./mercado-livre.types.js";

export interface MercadoLivreOAuthConfig {
  clientId?: string | undefined;
  clientSecret?: string | undefined;
  redirectUri?: string | undefined;
}

export class FetchMercadoLivreClient implements MercadoLivreClient {
  constructor(private readonly config: MercadoLivreOAuthConfig) {}

  async exchangeCode(code: string) {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: this.config.clientId ?? "",
      client_secret: this.config.clientSecret ?? "",
      code,
      redirect_uri: this.config.redirectUri ?? ""
    });

    const response = await fetch("https://api.mercadolibre.com/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json"
      },
      body: body.toString()
    });

    if (!response.ok) {
      throw new Error(`Mercado Livre OAuth token exchange failed: ${response.status}`);
    }

    const data = (await response.json()) as {
      access_token: string;
      refresh_token: string;
      expires_in?: number;
      user_id: number | string;
    };

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresInSeconds: data.expires_in ?? 21600,
      userId: String(data.user_id)
    };
  }

  async refreshAccessToken(refreshToken: string) {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: this.config.clientId ?? "",
      client_secret: this.config.clientSecret ?? "",
      refresh_token: refreshToken
    });

    const response = await fetch("https://api.mercadolibre.com/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json"
      },
      body: body.toString()
    });

    if (!response.ok) {
      throw new Error(`Mercado Livre OAuth refresh failed: ${response.status}`);
    }

    const data = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? refreshToken,
      expiresInSeconds: data.expires_in ?? 21600
    };
  }

  async getCurrentUser(accessToken: string) {
    const response = await fetch("https://api.mercadolibre.com/users/me", {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (!response.ok) {
      throw new Error(`Mercado Livre users/me failed: ${response.status}`);
    }

    const data = (await response.json()) as { id: number | string; nickname: string };
    return {
      id: String(data.id),
      nickname: data.nickname
    };
  }

  async getQuestion(
    accessToken: string,
    questionId: string
  ): Promise<MercadoLivreQuestion> {
    const response = await fetch(
      `https://api.mercadolibre.com/questions/${encodeURIComponent(questionId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );

    if (!response.ok) {
      throw new Error(`Mercado Livre getQuestion failed: ${response.status}`);
    }

    const data = (await response.json()) as {
      id: number | string;
      text: string;
      status: string;
      item_id: string;
    };

    return {
      id: String(data.id),
      text: data.text,
      status: data.status,
      itemId: data.item_id
    };
  }

  async answerQuestion(
    accessToken: string,
    questionId: string,
    text: string
  ): Promise<void> {
    const response = await fetch("https://api.mercadolibre.com/answers", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        question_id: Number.isNaN(Number(questionId)) ? questionId : Number(questionId),
        text
      })
    });

    if (!response.ok) {
      throw new Error(`Mercado Livre answerQuestion failed: ${response.status}`);
    }
  }

  async getPackMessage(
    accessToken: string,
    resourcePath: string
  ): Promise<MercadoLivreInboundPackMessage | null> {
    const normalizedPath = resourcePath.startsWith("/")
      ? resourcePath
      : `/${resourcePath}`;
    const response = await fetch(`https://api.mercadolibre.com${normalizedPath}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      from?: { user_id?: number | string };
      text?: string;
      message_resources?: Array<{ id?: string; name?: string }>;
    };

    const text = typeof data.text === "string" ? data.text.trim() : "";
    const senderId =
      data.from?.user_id !== undefined ? String(data.from.user_id) : "";
    const packId =
      data.message_resources?.find((r) => r.name === "packs")?.id ?? senderId;

    if (!text || !senderId) {
      return null;
    }

    return { senderId, text, packId };
  }

  async sendPackMessage(
    accessToken: string,
    packId: string,
    sellerId: string,
    text: string
  ): Promise<void> {
    const response = await fetch(
      `https://api.mercadolibre.com/messages/packs/${encodeURIComponent(packId)}/sellers/${encodeURIComponent(sellerId)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: { user_id: Number(sellerId) || sellerId },
          text
        })
      }
    );

    if (!response.ok) {
      throw new Error(`Mercado Livre sendPackMessage failed: ${response.status}`);
    }
  }
}
