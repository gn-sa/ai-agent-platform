import type {
  AdminAgent,
  AdminAuthResponse,
  AdminChannelConnection,
  AdminChannelType,
  AdminConversation,
  AdminConversationMessage,
  AdminKnowledgeDocument,
  AdminLeadSummary,
  AdminModelCatalogItem,
  AdminTenant,
  AdminTenantCalendar,
  AdminTenantMercadoLivre,
  AdminTenantWhatsAppConfig,
  AdminToolCatalogItem,
  CreateAgentInput,
  CreateKnowledgeDocumentInput,
  CreateTenantInput,
  TenantScheduleConfig,
  UpdateAgentInput,
  UpdateTenantCalendarInput,
  UpdateTenantInput,
  UpdateTenantMercadoLivreInput,
  UpdateTenantWhatsAppConfigInput,
  UpsertChannelConnectionInput
} from "@/types/admin";

export class AdminApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

async function parseErrorResponse(response: Response): Promise<AdminApiError> {
  let code = "HTTP_ERROR";
  let fallbackMessage = "Ocorreu um erro ao se comunicar com o servidor.";

  try {
    const payload = (await response.json()) as {
      error?: { code?: string; message?: string };
    };
    if (typeof payload?.error?.code === "string") {
      code = payload.error.code;
    }
    if (typeof payload?.error?.message === "string") {
      fallbackMessage = payload.error.message;
    }
  } catch {
    // Ignore non-JSON error body.
  }

  switch (response.status) {
    case 400:
      return new AdminApiError(response.status, code, "Dados inválidos. Verifique os campos.");
    case 401:
      return new AdminApiError(
        response.status,
        code,
        "Credencial inválida ou sessão expirada."
      );
    case 404:
      return new AdminApiError(response.status, code, "Registro não encontrado.");
    case 409:
      return new AdminApiError(
        response.status,
        code,
        "Já existe um registro com este identificador."
      );
    case 502:
      return new AdminApiError(
        response.status,
        code,
        "Não foi possível conectar ao backend da plataforma."
      );
    case 503:
      return new AdminApiError(
        response.status,
        code,
        "Autenticação administrativa não configurada no servidor."
      );
    default:
      return new AdminApiError(response.status, code, fallbackMessage);
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {})
      }
    });
  } catch {
    throw new AdminApiError(
      0,
      "NETWORK_ERROR",
      "Não foi possível conectar ao servidor. Verifique sua conexão."
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as T;
}

export async function loginAdmin(apiKey: string): Promise<AdminAuthResponse> {
  return requestJson<AdminAuthResponse>("/api/admin-auth/login", {
    method: "POST",
    body: JSON.stringify({ apiKey })
  });
}

export async function logoutAdmin(): Promise<AdminAuthResponse> {
  return requestJson<AdminAuthResponse>("/api/admin-auth/logout", {
    method: "POST"
  });
}

export async function getAdminSession(): Promise<AdminAuthResponse> {
  return requestJson<AdminAuthResponse>("/api/admin-auth/session", {
    method: "GET"
  });
}

export async function listTenants(): Promise<AdminTenant[]> {
  const payload = await requestJson<{ data: AdminTenant[] }>("/api/admin/tenants", {
    method: "GET"
  });
  return payload.data;
}

export async function createTenant(input: CreateTenantInput): Promise<AdminTenant> {
  const payload = await requestJson<{ data: AdminTenant }>("/api/admin/tenants", {
    method: "POST",
    body: JSON.stringify(input)
  });
  return payload.data;
}

export async function getTenant(tenantId: string): Promise<AdminTenant> {
  const payload = await requestJson<{ data: AdminTenant }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}`,
    { method: "GET" }
  );
  return payload.data;
}

export async function updateTenant(
  tenantId: string,
  input: UpdateTenantInput
): Promise<AdminTenant> {
  const payload = await requestJson<{ data: AdminTenant }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input)
    }
  );
  return payload.data;
}

export async function getTenantAgent(tenantId: string): Promise<AdminAgent | null> {
  try {
    const payload = await requestJson<{ data: AdminAgent }>(
      `/api/admin/tenants/${encodeURIComponent(tenantId)}/agents`,
      { method: "GET" }
    );
    return payload.data;
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export async function createAgent(
  tenantId: string,
  input: CreateAgentInput
): Promise<AdminAgent> {
  const payload = await requestJson<{ data: AdminAgent }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/agents`,
    {
      method: "POST",
      body: JSON.stringify(input)
    }
  );
  return payload.data;
}

export async function updateAgent(
  tenantId: string,
  agentId: string,
  input: UpdateAgentInput
): Promise<AdminAgent> {
  const payload = await requestJson<{ data: AdminAgent }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/agents/${encodeURIComponent(agentId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input)
    }
  );
  return payload.data;
}

export async function listModels(): Promise<AdminModelCatalogItem[]> {
  const payload = await requestJson<{ data: AdminModelCatalogItem[] }>("/api/admin/models", {
    method: "GET"
  });
  return payload.data;
}

export async function listTools(): Promise<AdminToolCatalogItem[]> {
  const payload = await requestJson<{ data: AdminToolCatalogItem[] }>("/api/admin/tools", {
    method: "GET"
  });
  return payload.data;
}

export async function listTenantConversations(
  tenantId: string
): Promise<AdminConversation[]> {
  const payload = await requestJson<{ data: AdminConversation[] }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/conversations`,
    { method: "GET" }
  );
  return payload.data;
}

export async function listConversationMessages(
  tenantId: string,
  conversationId: string
): Promise<AdminConversationMessage[]> {
  const payload = await requestJson<{ data: AdminConversationMessage[] }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/conversations/${encodeURIComponent(conversationId)}/messages`,
    { method: "GET" }
  );
  return payload.data;
}

export async function closeConversation(
  tenantId: string,
  conversationId: string
): Promise<AdminConversation> {
  const payload = await requestJson<{ data: AdminConversation }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/conversations/${encodeURIComponent(conversationId)}/close`,
    { method: "POST" }
  );
  return payload.data;
}

export async function listTenantKnowledge(
  tenantId: string
): Promise<AdminKnowledgeDocument[]> {
  const payload = await requestJson<{ data: AdminKnowledgeDocument[] }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/knowledge`,
    { method: "GET" }
  );
  return payload.data;
}

export async function createTenantKnowledge(
  tenantId: string,
  input: CreateKnowledgeDocumentInput
): Promise<AdminKnowledgeDocument> {
  const payload = await requestJson<{ data: AdminKnowledgeDocument }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/knowledge`,
    {
      method: "POST",
      body: JSON.stringify(input)
    }
  );
  return payload.data;
}

export async function deleteTenantKnowledge(
  tenantId: string,
  documentId: string
): Promise<void> {
  await requestJson<{ data: { deleted: boolean; id: string } }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/knowledge/${encodeURIComponent(documentId)}`,
    { method: "DELETE" }
  );
}

export async function listTenantChannels(
  tenantId: string
): Promise<AdminChannelConnection[]> {
  const payload = await requestJson<{ data: AdminChannelConnection[] }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/channels`,
    { method: "GET" }
  );
  return payload.data;
}

export async function upsertTenantChannel(
  tenantId: string,
  channel: AdminChannelType,
  input: UpsertChannelConnectionInput
): Promise<AdminChannelConnection> {
  const payload = await requestJson<{ data: AdminChannelConnection }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/channels/${encodeURIComponent(channel)}`,
    {
      method: "PUT",
      body: JSON.stringify(input)
    }
  );
  return payload.data;
}

export async function resumeConversationAi(
  conversationId: string
): Promise<AdminConversation> {
  const payload = await requestJson<{ data: AdminConversation }>(
    `/api/admin/conversations/${encodeURIComponent(conversationId)}/resume-ai`,
    { method: "POST" }
  );
  return payload.data;
}

export async function getTenantCalendar(
  tenantId: string
): Promise<AdminTenantCalendar> {
  const payload = await requestJson<{ data: AdminTenantCalendar }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/calendar`,
    { method: "GET" }
  );
  return payload.data;
}

export async function getCalendarConnectUrl(tenantId: string): Promise<string> {
  const payload = await requestJson<{ data: { url: string } }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/calendar/connect-url`,
    { method: "GET" }
  );
  return payload.data.url;
}

export async function createCalendarConnectLink(
  tenantId: string
): Promise<{ url: string; expiresAt: string }> {
  const payload = await requestJson<{ data: { url: string; expiresAt: string } }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/calendar/connect-link`,
    { method: "POST" }
  );
  return payload.data;
}

export async function updateTenantCalendar(
  tenantId: string,
  input: UpdateTenantCalendarInput
): Promise<AdminTenantCalendar> {
  const payload = await requestJson<{ data: AdminTenantCalendar }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/calendar`,
    {
      method: "PUT",
      body: JSON.stringify(input)
    }
  );
  return payload.data;
}

export async function getTenantCalendarSchedule(
  tenantId: string
): Promise<TenantScheduleConfig> {
  const payload = await requestJson<{ data: TenantScheduleConfig }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/calendar/schedule`,
    { method: "GET" }
  );
  return payload.data;
}

export async function updateTenantCalendarSchedule(
  tenantId: string,
  input: TenantScheduleConfig
): Promise<TenantScheduleConfig> {
  const payload = await requestJson<{ data: TenantScheduleConfig }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/calendar/schedule`,
    {
      method: "PUT",
      body: JSON.stringify(input)
    }
  );
  return payload.data;
}

export async function listTenantLeads(tenantId: string): Promise<AdminLeadSummary[]> {
  const payload = await requestJson<{ data: AdminLeadSummary[] }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/leads`,
    { method: "GET" }
  );
  return payload.data;
}

export async function getTenantMercadoLivre(
  tenantId: string
): Promise<AdminTenantMercadoLivre> {
  const payload = await requestJson<{ data: AdminTenantMercadoLivre }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/mercadolivre`,
    { method: "GET" }
  );
  return payload.data;
}

export async function getMercadoLivreConnectUrl(tenantId: string): Promise<string> {
  const payload = await requestJson<{ data: { url: string } }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/mercadolivre/connect-url`,
    { method: "GET" }
  );
  return payload.data.url;
}

export async function updateTenantMercadoLivre(
  tenantId: string,
  input: UpdateTenantMercadoLivreInput
): Promise<AdminTenantMercadoLivre> {
  const payload = await requestJson<{ data: AdminTenantMercadoLivre }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/mercadolivre`,
    {
      method: "PUT",
      body: JSON.stringify(input)
    }
  );
  return payload.data;
}

export async function getTenantWhatsAppConfig(
  tenantId: string
): Promise<AdminTenantWhatsAppConfig> {
  const payload = await requestJson<{ data: AdminTenantWhatsAppConfig }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/whatsapp`,
    { method: "GET" }
  );
  return payload.data;
}

export async function updateTenantWhatsAppConfig(
  tenantId: string,
  input: UpdateTenantWhatsAppConfigInput
): Promise<AdminTenantWhatsAppConfig> {
  const payload = await requestJson<{ data: AdminTenantWhatsAppConfig }>(
    `/api/admin/tenants/${encodeURIComponent(tenantId)}/whatsapp`,
    {
      method: "PUT",
      body: JSON.stringify(input)
    }
  );
  return payload.data;
}

export const listAdminTenants = listTenants;
export const listAdminModels = listModels;
export const listAdminTools = listTools;
