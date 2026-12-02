import type { GetChatHistoryResponse, SendChatMessageResponse } from "@/types/chat";

export class ChatApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ChatApiError";
  }
}

function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

function mapHttpErrorMessage(status: number, code: string): string {
  switch (status) {
    case 400:
      return "Não foi possível enviar a mensagem. Verifique o texto informado.";
    case 401:
      return "Sua sessão expirou ou é inválida. Inicie uma nova conversa.";
    case 403:
      return "Este atendimento não está disponível no momento.";
    case 404:
      return "Atendimento não encontrado para este endereço.";
    case 409:
      return code === "CONVERSATION_BUSY"
        ? "Aguarde a resposta da mensagem anterior antes de enviar outra."
        : "Esta conversa foi encerrada. Inicie uma nova conversa para continuar.";
    case 429:
      return "Muitas mensagens em pouco tempo. Aguarde alguns instantes e tente novamente.";
    case 503:
      return "O assistente está temporariamente indisponível. Tente novamente em instantes.";
    default:
      return "Ocorreu um erro inesperado ao se comunicar com o atendimento.";
  }
}

async function parseErrorResponse(response: Response): Promise<ChatApiError> {
  let code = "HTTP_ERROR";

  try {
    const payload = (await response.json()) as {
      error?: { code?: string };
    };
    if (typeof payload?.error?.code === "string") {
      code = payload.error.code;
    }
  } catch {
    // Ignore non-JSON error body.
  }

  return new ChatApiError(
    response.status,
    code,
    mapHttpErrorMessage(response.status, code)
  );
}

export interface SendMessageParams {
  tenantSlug: string;
  message: string;
  conversationId?: string;
  sessionToken?: string;
}

export async function sendChatMessage(
  params: SendMessageParams
): Promise<SendChatMessageResponse> {
  const baseUrl = getApiBaseUrl();
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };

  if (params.sessionToken) {
    headers["x-visitor-session"] = params.sessionToken;
  }

  const body = params.conversationId
    ? { message: params.message, conversationId: params.conversationId }
    : { message: params.message };

  let response: Response;
  try {
    response = await fetch(
      `${baseUrl}/api/chat/${encodeURIComponent(params.tenantSlug)}/messages`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(body)
      }
    );
  } catch {
    throw new ChatApiError(
      0,
      "NETWORK_ERROR",
      "Não foi possível conectar ao servidor. Verifique sua conexão."
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const json = (await response.json()) as { data: SendChatMessageResponse };
  return json.data;
}

export interface FetchHistoryParams {
  tenantSlug: string;
  conversationId: string;
  sessionToken: string;
}

export async function fetchChatHistory(
  params: FetchHistoryParams
): Promise<GetChatHistoryResponse> {
  const baseUrl = getApiBaseUrl();

  let response: Response;
  try {
    response = await fetch(
      `${baseUrl}/api/chat/${encodeURIComponent(params.tenantSlug)}/conversations/${encodeURIComponent(params.conversationId)}/messages`,
      {
        method: "GET",
        headers: {
          "x-visitor-session": params.sessionToken
        }
      }
    );
  } catch {
    throw new ChatApiError(
      0,
      "NETWORK_ERROR",
      "Não foi possível carregar o histórico. Verifique sua conexão."
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const json = (await response.json()) as { data: GetChatHistoryResponse };
  return json.data;
}
