import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ADMIN_SESSION_COOKIE_NAME,
  getAdminApiKey,
  getBackendApiUrl,
  verifyAdminSessionToken
} from "@/lib/admin-auth";
import type {
  AdminAgent,
  AdminChannelConnection,
  AdminConversation,
  AdminKnowledgeDocument,
  AdminLeadSummary,
  AdminModelCatalogItem,
  AdminTenant,
  AdminTenantCalendar,
  AdminTenantMercadoLivre,
  AdminTenantWhatsAppConfig,
  AdminToolCatalogItem,
  TenantScheduleConfig
} from "@/types/admin";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AdminOverviewData {
  tenants: AdminTenant[];
  models: AdminModelCatalogItem[];
  backendError: string | null;
}

export interface AdminTenantsData {
  tenants: AdminTenant[];
  backendError: string | null;
}

export interface AdminTenantDetailData {
  tenant: AdminTenant | null;
  agent: AdminAgent | null;
  models: AdminModelCatalogItem[];
  tools: AdminToolCatalogItem[];
  knowledgeDocuments: AdminKnowledgeDocument[];
  channels: AdminChannelConnection[];
  calendar: AdminTenantCalendar | null;
  scheduleConfig: TenantScheduleConfig | null;
  leads: AdminLeadSummary[];
  mercadoLivre: AdminTenantMercadoLivre | null;
  whatsappConfig: AdminTenantWhatsAppConfig | null;
  notFound: boolean;
  backendError: string | null;
}

export interface AdminConversationsPageData {
  tenants: AdminTenant[];
  selectedTenantId: string | null;
  conversations: AdminConversation[];
  backendError: string | null;
}

export async function requireAdminServerSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;

  if (!verifyAdminSessionToken(token)) {
    redirect("/admin/login");
  }
}

class BackendHttpError extends Error {
  constructor(public readonly status: number) {
    super(`Backend responded with status ${status}`);
  }
}

function formatBackendErrorMessage(error: unknown): string {
  if (error instanceof BackendHttpError) {
    return `O backend retornou erro HTTP ${error.status} ao carregar os dados administrativos.`;
  }

  return "Não foi possível conectar ao backend da plataforma. Verifique se a API está em execução.";
}

async function fetchBackendResource<T>(path: string, adminApiKey: string): Promise<T> {
  const response = await fetch(`${getBackendApiUrl()}/api/admin/${path}`, {
    method: "GET",
    headers: {
      "x-admin-api-key": adminApiKey
    },
    cache: "no-store"
  });

  if (!response.ok) {
    throw new BackendHttpError(response.status);
  }

  const payload = (await response.json()) as { data: T };
  return payload.data;
}

export async function fetchAdminOverviewData(): Promise<AdminOverviewData> {
  const adminApiKey = getAdminApiKey();
  if (!adminApiKey) {
    return {
      tenants: [],
      models: [],
      backendError: "A chave administrativa não está configurada no servidor."
    };
  }

  try {
    const [tenants, models] = await Promise.all([
      fetchBackendResource<AdminTenant[]>("tenants", adminApiKey),
      fetchBackendResource<AdminModelCatalogItem[]>("models", adminApiKey)
    ]);

    return {
      tenants,
      models,
      backendError: null
    };
  } catch (error) {
    return {
      tenants: [],
      models: [],
      backendError: formatBackendErrorMessage(error)
    };
  }
}

export async function fetchAdminTenantsData(): Promise<AdminTenantsData> {
  const adminApiKey = getAdminApiKey();
  if (!adminApiKey) {
    return {
      tenants: [],
      backendError: "A chave administrativa não está configurada no servidor."
    };
  }

  try {
    const tenants = await fetchBackendResource<AdminTenant[]>("tenants", adminApiKey);
    return { tenants, backendError: null };
  } catch (error) {
    return {
      tenants: [],
      backendError: formatBackendErrorMessage(error)
    };
  }
}

export async function fetchAdminTenantDetailData(
  tenantId: string
): Promise<AdminTenantDetailData> {
  if (!UUID_REGEX.test(tenantId)) {
    return {
      tenant: null,
      agent: null,
      models: [],
      tools: [],
      knowledgeDocuments: [],
      channels: [],
      calendar: null,
      scheduleConfig: null,
      leads: [],
      mercadoLivre: null,
      whatsappConfig: null,
      notFound: true,
      backendError: null
    };
  }

  const adminApiKey = getAdminApiKey();
  if (!adminApiKey) {
    return {
      tenant: null,
      agent: null,
      models: [],
      tools: [],
      knowledgeDocuments: [],
      channels: [],
      calendar: null,
      scheduleConfig: null,
      leads: [],
      mercadoLivre: null,
      whatsappConfig: null,
      notFound: false,
      backendError: "A chave administrativa não está configurada no servidor."
    };
  }

  try {
    const tenant = await fetchBackendResource<AdminTenant>(
      `tenants/${tenantId}`,
      adminApiKey
    );

    const [
      agent,
      models,
      tools,
      knowledgeDocuments,
      channels,
      calendar,
      scheduleConfig,
      leads,
      mercadoLivre,
      whatsappConfig
    ] = await Promise.all([
      fetchBackendResource<AdminAgent>(`tenants/${tenantId}/agents`, adminApiKey).catch(
        (error: unknown) => {
          if (error instanceof BackendHttpError && error.status === 404) {
            return null;
          }
          throw error;
        }
      ),
      fetchBackendResource<AdminModelCatalogItem[]>("models", adminApiKey),
      fetchBackendResource<AdminToolCatalogItem[]>("tools", adminApiKey),
      fetchBackendResource<AdminKnowledgeDocument[]>(
        `tenants/${tenantId}/knowledge`,
        adminApiKey
      ),
      fetchBackendResource<AdminChannelConnection[]>(
        `tenants/${tenantId}/channels`,
        adminApiKey
      ),
      fetchBackendResource<AdminTenantCalendar>(
        `tenants/${tenantId}/calendar`,
        adminApiKey
      ),
      fetchBackendResource<TenantScheduleConfig>(
        `tenants/${tenantId}/calendar/schedule`,
        adminApiKey
      ).catch(() => null),
      fetchBackendResource<AdminLeadSummary[]>(`tenants/${tenantId}/leads`, adminApiKey),
      fetchBackendResource<AdminTenantMercadoLivre>(
        `tenants/${tenantId}/mercadolivre`,
        adminApiKey
      ),
      fetchBackendResource<AdminTenantWhatsAppConfig>(
        `tenants/${tenantId}/whatsapp`,
        adminApiKey
      ).catch(() => null)
    ]);

    return {
      tenant,
      agent,
      models,
      tools,
      knowledgeDocuments,
      channels,
      calendar,
      scheduleConfig,
      leads,
      mercadoLivre,
      whatsappConfig,
      notFound: false,
      backendError: null
    };
  } catch (error) {
    if (error instanceof BackendHttpError && (error.status === 404 || error.status === 400)) {
      return {
        tenant: null,
        agent: null,
        models: [],
        tools: [],
        knowledgeDocuments: [],
        channels: [],
        calendar: null,
        scheduleConfig: null,
        leads: [],
        mercadoLivre: null,
        whatsappConfig: null,
        notFound: true,
        backendError: null
      };
    }

    return {
      tenant: null,
      agent: null,
      models: [],
      tools: [],
      knowledgeDocuments: [],
      channels: [],
      calendar: null,
      scheduleConfig: null,
      leads: [],
      mercadoLivre: null,
      whatsappConfig: null,
      notFound: false,
      backendError: formatBackendErrorMessage(error)
    };
  }
}

export async function fetchAdminConversationsPageData(
  initialTenantId?: string
): Promise<AdminConversationsPageData> {
  const adminApiKey = getAdminApiKey();
  if (!adminApiKey) {
    return {
      tenants: [],
      selectedTenantId: null,
      conversations: [],
      backendError: "A chave administrativa não está configurada no servidor."
    };
  }

  try {
    const tenants = await fetchBackendResource<AdminTenant[]>("tenants", adminApiKey);
    if (tenants.length === 0) {
      return {
        tenants: [],
        selectedTenantId: null,
        conversations: [],
        backendError: null
      };
    }

    const matchedTenant =
      initialTenantId && UUID_REGEX.test(initialTenantId)
        ? tenants.find((t) => t.id === initialTenantId)
        : undefined;
    const selectedTenantId = matchedTenant ? matchedTenant.id : tenants[0].id;

    const conversations = await fetchBackendResource<AdminConversation[]>(
      `tenants/${selectedTenantId}/conversations`,
      adminApiKey
    );

    return {
      tenants,
      selectedTenantId,
      conversations,
      backendError: null
    };
  } catch (error) {
    return {
      tenants: [],
      selectedTenantId: null,
      conversations: [],
      backendError: formatBackendErrorMessage(error)
    };
  }
}
