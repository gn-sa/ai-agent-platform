"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  AdminApiError,
  closeConversation,
  listConversationMessages,
  listTenantConversations,
  resumeConversationAi
} from "@/services/admin-api";
import type {
  AdminConversation,
  AdminConversationMessage,
  AdminConversationMessageRole,
  AdminTenant
} from "@/types/admin";

type StatusFilter = "all" | "open" | "closed";

interface ConversationsMonitorProps {
  tenants: AdminTenant[];
  initialTenantId: string | null;
  initialConversations: AdminConversation[];
  initialError: string | null;
}

function formatDateTimePtBr(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }

  return date.toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  });
}

function formatRoleLabel(role: AdminConversationMessageRole): string {
  switch (role) {
    case "user":
      return "Visitante";
    case "assistant":
      return "Assistente";
    case "tool":
      return "Ferramenta";
    case "system":
      return "Sistema";
  }
}

export function ConversationsMonitor({
  tenants,
  initialTenantId,
  initialConversations,
  initialError
}: ConversationsMonitorProps) {
  const router = useRouter();
  const [selectedTenantId, setSelectedTenantId] = useState<string>(initialTenantId ?? "");
  const [conversations, setConversations] =
    useState<AdminConversation[]>(initialConversations);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AdminConversationMessage[]>([]);
  const [isLoadingConversations, setIsLoadingConversations] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isResumingAi, setIsResumingAi] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const filteredConversations = useMemo(() => {
    if (statusFilter === "all") {
      return conversations;
    }
    return conversations.filter((conv) => conv.status === statusFilter);
  }, [conversations, statusFilter]);

  const selectedConversation = useMemo(
    () => conversations.find((conv) => conv.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId]
  );

  function handleApiError(error: unknown, fallbackMessage: string) {
    if (error instanceof AdminApiError) {
      if (error.status === 401) {
        router.push("/admin/login");
        return;
      }
      setErrorMessage(error.message);
      return;
    }

    setErrorMessage(fallbackMessage);
  }

  async function loadConversationsForTenant(tenantId: string, preserveSelection = false) {
    if (!tenantId) {
      setConversations([]);
      setSelectedConversationId(null);
      setMessages([]);
      return;
    }

    setIsLoadingConversations(true);
    setErrorMessage(null);
    setStatusMessage(null);

    if (!preserveSelection) {
      setSelectedConversationId(null);
      setMessages([]);
    }

    try {
      const list = await listTenantConversations(tenantId);
      setConversations(list);

      if (preserveSelection && selectedConversationId) {
        const stillExists = list.some((c) => c.id === selectedConversationId);
        if (stillExists) {
          const updatedMsgs = await listConversationMessages(
            tenantId,
            selectedConversationId
          );
          setMessages(updatedMsgs);
        } else {
          setSelectedConversationId(null);
          setMessages([]);
        }
      }
    } catch (error) {
      handleApiError(error, "Não foi possível carregar as conversas do tenant.");
    } finally {
      setIsLoadingConversations(false);
    }
  }

  async function handleTenantChange(nextTenantId: string) {
    setSelectedTenantId(nextTenantId);
    await loadConversationsForTenant(nextTenantId, false);
  }

  async function handleSelectConversation(conversationId: string) {
    if (!selectedTenantId) {
      return;
    }

    setSelectedConversationId(conversationId);
    setIsLoadingMessages(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const loadedMessages = await listConversationMessages(
        selectedTenantId,
        conversationId
      );
      setMessages(loadedMessages);
    } catch (error) {
      setMessages([]);
      handleApiError(error, "Não foi possível carregar as mensagens da conversa.");
    } finally {
      setIsLoadingMessages(false);
    }
  }

  async function handleCloseConversation() {
    if (!selectedTenantId || !selectedConversation || selectedConversation.status !== "open") {
      return;
    }

    setIsClosing(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const closed = await closeConversation(selectedTenantId, selectedConversation.id);
      setConversations((prev) =>
        prev.map((item) => (item.id === closed.id ? closed : item))
      );
      setStatusMessage("Conversa encerrada com sucesso.");
    } catch (error) {
      handleApiError(error, "Não foi possível encerrar a conversa.");
    } finally {
      setIsClosing(false);
    }
  }

  async function handleResumeAi() {
    if (!selectedConversation || !selectedConversation.aiPaused) {
      return;
    }

    setIsResumingAi(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const updated = await resumeConversationAi(selectedConversation.id);
      setConversations((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setStatusMessage("IA retomada com sucesso.");
    } catch (error) {
      handleApiError(error, "Não foi possível retomar a IA.");
    } finally {
      setIsResumingAi(false);
    }
  }

  return (
    <div className="admin-container">
      <div className="admin-page-header">
        <h1 className="admin-page-title">Conversas</h1>
        <p className="admin-page-subtitle">
          Acompanhe o histórico de atendimentos por tenant e encerre conversas abertas.
        </p>
      </div>

      {errorMessage ? (
        <div className="admin-alert admin-alert-error" role="alert">
          {errorMessage}
        </div>
      ) : null}

      {statusMessage ? (
        <div className="admin-alert admin-alert-success" role="status">
          {statusMessage}
        </div>
      ) : null}

      <section className="admin-card admin-toolbar" aria-label="Filtros de conversas">
        <div className="admin-toolbar-fields">
          <div className="admin-field">
            <label htmlFor="conversations-tenant-select" className="admin-label">
              Tenant
            </label>
            <select
              id="conversations-tenant-select"
              className="admin-select"
              value={selectedTenantId}
              onChange={(event) => void handleTenantChange(event.target.value)}
              disabled={tenants.length === 0 || isLoadingConversations}
            >
              {tenants.length === 0 ? (
                <option value="">Nenhum tenant cadastrado</option>
              ) : (
                tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.name} (/{tenant.slug})
                    {tenant.status === "inactive" ? " — Inativo" : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="admin-field">
            <label htmlFor="conversations-status-filter" className="admin-label">
              Status
            </label>
            <select
              id="conversations-status-filter"
              className="admin-select"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
              disabled={isLoadingConversations}
            >
              <option value="all">Todas</option>
              <option value="open">Abertas</option>
              <option value="closed">Encerradas</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          className="admin-button admin-button-secondary"
          onClick={() => void loadConversationsForTenant(selectedTenantId, true)}
          disabled={!selectedTenantId || isLoadingConversations}
        >
          {isLoadingConversations ? "Atualizando..." : "Atualizar"}
        </button>
      </section>

      <div className="admin-conversations-layout">
        <section className="admin-card" aria-labelledby="conversations-list-title">
          <div className="admin-card-header">
            <h2 id="conversations-list-title" className="admin-card-title">
              Conversas ({filteredConversations.length})
            </h2>
          </div>

          {isLoadingConversations ? (
            <p className="admin-empty-text">Carregando conversas...</p>
          ) : filteredConversations.length === 0 ? (
            <p className="admin-empty-text">
              {conversations.length === 0
                ? "Nenhuma conversa registrada para este tenant."
                : "Nenhuma conversa encontrada para o filtro selecionado."}
            </p>
          ) : (
            <ul className="admin-list">
              {filteredConversations.map((conv) => {
                const isSelected = conv.id === selectedConversationId;
                return (
                  <li key={conv.id}>
                    <button
                      type="button"
                      className={`admin-conversation-item ${
                        isSelected ? "admin-conversation-item-selected" : ""
                      }`}
                      onClick={() => void handleSelectConversation(conv.id)}
                      aria-current={isSelected ? "true" : undefined}
                    >
                      <div className="admin-conversation-item-top">
                        <span className="admin-list-title">
                          #{conv.id.slice(0, 8)}
                        </span>
                        <div className="admin-list-actions">
                          {conv.aiPaused ? (
                            <span className="admin-status-badge admin-badge-handoff">
                              Aguardando Humano
                            </span>
                          ) : null}
                          <span
                            className={`admin-status-badge ${
                              conv.status === "open"
                                ? "admin-status-active"
                                : "admin-status-inactive"
                            }`}
                          >
                            {conv.status === "open" ? "Aberta" : "Encerrada"}
                          </span>
                        </div>
                      </div>
                      <div className="admin-conversation-item-meta">
                        <span>Canal: {conv.channel}</span>
                        <span>{formatDateTimePtBr(conv.createdAt)}</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="admin-card" aria-labelledby="conversation-thread-title">
          {!selectedConversation ? (
            <div className="admin-thread-empty">
              <h2 id="conversation-thread-title" className="admin-card-title">
                Detalhes da conversa
              </h2>
              <p className="admin-empty-text">
                Selecione uma conversa na lista ao lado para visualizar as mensagens.
              </p>
            </div>
          ) : (
            <>
              <div className="admin-thread-header">
                <div className="admin-list-main">
                  <h2 id="conversation-thread-title" className="admin-card-title">
                    Conversa #{selectedConversation.id.slice(0, 8)}
                  </h2>
                  <span className="admin-list-meta">
                    ID completo: {selectedConversation.id} • Canal:{" "}
                    {selectedConversation.channel}
                  </span>
                </div>
                <div className="admin-list-actions">
                  {selectedConversation.aiPaused ? (
                    <span className="admin-status-badge admin-badge-handoff">
                      Aguardando Humano
                    </span>
                  ) : null}
                  <span
                    className={`admin-status-badge ${
                      selectedConversation.status === "open"
                        ? "admin-status-active"
                        : "admin-status-inactive"
                    }`}
                  >
                    {selectedConversation.status === "open" ? "Aberta" : "Encerrada"}
                  </span>
                  {selectedConversation.aiPaused ? (
                    <button
                      type="button"
                      className="admin-button admin-button-primary"
                      onClick={() => void handleResumeAi()}
                      disabled={isResumingAi}
                    >
                      {isResumingAi ? "Retomando..." : "Retomar IA"}
                    </button>
                  ) : null}
                  {selectedConversation.status === "open" ? (
                    <button
                      type="button"
                      className="admin-button admin-button-secondary"
                      onClick={() => void handleCloseConversation()}
                      disabled={isClosing}
                    >
                      {isClosing ? "Encerrando..." : "Encerrar conversa"}
                    </button>
                  ) : null}
                </div>
              </div>

              {selectedConversation.aiPaused ? (
                <div className="admin-handoff-banner" role="note">
                  <strong>Atendimento humano solicitado</strong>
                  {selectedConversation.handoffReason ? (
                    <p className="admin-handoff-text">
                      Motivo: {selectedConversation.handoffReason}
                    </p>
                  ) : null}
                  {selectedConversation.handoffSummary ? (
                    <p className="admin-handoff-text">
                      Resumo: {selectedConversation.handoffSummary}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {isLoadingMessages ? (
                <p className="admin-empty-text">Carregando mensagens...</p>
              ) : messages.length === 0 ? (
                <p className="admin-empty-text">
                  Nenhuma mensagem registrada nesta conversa.
                </p>
              ) : (
                <ol className="admin-thread-messages">
                  {messages.map((msg) => (
                    <li
                      key={msg.id}
                      className={`admin-message admin-message-${msg.role}`}
                    >
                      <div className="admin-message-header">
                        <span className="admin-message-role">
                          {formatRoleLabel(msg.role)}
                        </span>
                        <span className="admin-message-time">
                          {formatDateTimePtBr(msg.createdAt)}
                        </span>
                      </div>
                      <p className="admin-message-content">{msg.content}</p>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
