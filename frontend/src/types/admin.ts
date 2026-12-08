export type TenantStatus = "active" | "inactive";
export type AgentStatus = "active" | "inactive";
export type AdminConversationStatus = "open" | "closed";
export type AdminConversationMessageRole = "user" | "assistant" | "tool" | "system";

export interface AdminTenant {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  allowedOrigins?: string[];
  createdAt: string;
}

export interface CreateTenantInput {
  name: string;
  slug: string;
  status?: TenantStatus;
  allowedOrigins?: string[];
}

export interface UpdateTenantInput {
  name?: string;
  status?: TenantStatus;
  allowedOrigins?: string[];
}

export interface AdminAgent {
  id: string;
  tenantId: string;
  name: string;
  instructions: string;
  model: string;
  allowedTools: string[];
  status: AgentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAgentInput {
  name: string;
  instructions: string;
  model: string;
  allowedTools?: string[];
  status?: AgentStatus;
}

export interface UpdateAgentInput {
  name?: string;
  instructions?: string;
  model?: string;
  allowedTools?: string[];
  status?: AgentStatus;
}

export interface AdminModelCatalogItem {
  id: string;
  provider: string;
  available: boolean;
}

export interface AdminToolCatalogItem {
  name: string;
  description: string;
  parametersSchema: Record<string, unknown>;
}

export type ToolCatalogItem = AdminToolCatalogItem;

export interface AdminAuthResponse {
  authenticated: boolean;
}

export interface AdminConversation {
  id: string;
  tenantId: string;
  agentId: string;
  channel: string;
  status: AdminConversationStatus;
  aiPaused?: boolean;
  handoffRequestedAt?: string | null;
  handoffReason?: string | null;
  handoffSummary?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminConversationMessage {
  id: string;
  conversationId: string;
  tenantId: string;
  role: AdminConversationMessageRole;
  content: string;
  createdAt: string;
}

export interface AdminKnowledgeDocument {
  id: string;
  tenantId: string;
  title: string;
  content: string;
  status: string;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateKnowledgeDocumentInput {
  title: string;
  content: string;
  status?: "active" | "inactive";
}

export type AdminChannelType = "whatsapp" | "instagram" | "telegram";
export type AdminChannelProvider = "meta" | "evolution" | "telegram";
export type AdminChannelStatus = "active" | "inactive";

export interface AdminChannelConnection {
  id: string;
  tenantId: string;
  channel: AdminChannelType;
  provider: AdminChannelProvider;
  status: AdminChannelStatus;
  verifyToken: string | null;
  hasAccessToken: boolean;
  externalAccountId: string | null;
  apiBaseUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertChannelConnectionInput {
  provider: AdminChannelProvider;
  status: AdminChannelStatus;
  verifyToken?: string | null;
  accessToken?: string | null;
  externalAccountId?: string | null;
  apiBaseUrl?: string | null;
}

export type AdminQualificationLevel = "hot" | "warm" | "cold";

export interface AdminLeadSummary {
  id: string;
  tenantId: string;
  conversationId: string;
  channel: string;
  contactName: string | null;
  contactInfo: string | null;
  interest: string;
  qualificationLevel: AdminQualificationLevel;
  summary: string;
  createdAt: string;
}

export interface AdminTenantCalendar {
  tenantId: string;
  provider: string;
  status: "connected" | "disconnected";
  calendarId: string;
  businessHoursStart: string;
  businessHoursEnd: string;
  slotDurationMinutes: number;
  timezone: string;
  oauthConfigured: boolean;
  updatedAt: string | null;
}

export interface UpdateTenantCalendarInput {
  status?: "connected" | "disconnected";
  calendarId?: string;
  businessHoursStart?: string;
  businessHoursEnd?: string;
  slotDurationMinutes?: number;
  timezone?: string;
}

export interface TenantScheduleConfig {
  timezone: string;
  workingDays: number[];
  startTime: string;
  endTime: string;
  lunchStart?: string | null;
  lunchEnd?: string | null;
  holidayCountry: string;
  holidayState?: string | null;
  customBlockedDates: string[];
  minNoticeMinutes: number;
}

export interface AdminTenantMercadoLivre {
  tenantId: string;
  status: "connected" | "disconnected";
  sellerId: string | null;
  sellerNickname: string | null;
  autoReplyQuestions: boolean;
  autoReplyMessages: boolean;
  oauthConfigured: boolean;
  updatedAt: string | null;
}

export interface UpdateTenantMercadoLivreInput {
  status?: "connected" | "disconnected";
  autoReplyQuestions?: boolean;
  autoReplyMessages?: boolean;
}

export type WhatsAppProviderType = "NONE" | "META_CLOUD" | "EVOLUTION";

export interface AdminTenantWhatsAppConfig {
  provider: WhatsAppProviderType;
  debounceMs: number;
  humanTakeoverMinutes: number;
  ignoredPhones: string[];
  ignoreGroups?: boolean;
  metaPhoneNumberId?: string;
  metaAccessToken?: string;
  metaVerifyToken?: string;
  metaAppSecret?: string;
  hasMetaAccessToken?: boolean;
  hasMetaVerifyToken?: boolean;
  hasMetaAppSecret?: boolean;
  evolutionBaseUrl?: string;
  evolutionApiKey?: string;
  evolutionInstanceName?: string;
  hasEvolutionApiKey?: boolean;
}

export interface UpdateTenantWhatsAppConfigInput {
  provider: WhatsAppProviderType;
  debounceMs?: number;
  humanTakeoverMinutes?: number;
  ignoredPhones?: string[];
  ignoreGroups?: boolean;
  metaPhoneNumberId?: string;
  metaAccessToken?: string;
  metaVerifyToken?: string;
  metaAppSecret?: string;
  evolutionBaseUrl?: string;
  evolutionApiKey?: string;
  evolutionInstanceName?: string;
}
