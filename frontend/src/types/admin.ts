export type TenantStatus = "active" | "inactive";
export type AgentStatus = "active" | "inactive";
export type AdminConversationStatus = "open" | "closed";
export type AdminConversationMessageRole = "user" | "assistant" | "tool" | "system";

export interface AdminTenant {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  createdAt: string;
}

export interface CreateTenantInput {
  name: string;
  slug: string;
  status?: TenantStatus;
}

export interface UpdateTenantInput {
  name?: string;
  status?: TenantStatus;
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
