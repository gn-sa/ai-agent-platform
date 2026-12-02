"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AdminApiError,
  getMercadoLivreConnectUrl,
  updateTenantMercadoLivre
} from "@/services/admin-api";
import type { AdminTenantMercadoLivre } from "@/types/admin";

interface TenantMercadoLivreManagerProps {
  tenantId: string;
  initialIntegration: AdminTenantMercadoLivre | null;
}

export function TenantMercadoLivreManager({
  tenantId,
  initialIntegration
}: TenantMercadoLivreManagerProps) {
  const router = useRouter();
  const [integration, setIntegration] =
    useState<AdminTenantMercadoLivre | null>(initialIntegration);
  const [autoReplyQuestions, setAutoReplyQuestions] = useState(
    initialIntegration?.autoReplyQuestions ?? true
  );
  const [autoReplyMessages, setAutoReplyMessages] = useState(
    initialIntegration?.autoReplyMessages ?? true
  );
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isConnected = integration?.status === "connected";

  async function handleConnect() {
    setIsConnecting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const url = await getMercadoLivreConnectUrl(tenantId);
      window.location.href = url;
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        router.push("/admin/login");
        return;
      }
      setErrorMessage(
        error instanceof AdminApiError
          ? error.message
          : "Não foi possível iniciar a conexão com o Mercado Livre."
      );
      setIsConnecting(false);
    }
  }

  async function handleDisconnect() {
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updated = await updateTenantMercadoLivre(tenantId, {
        status: "disconnected"
      });
      setIntegration(updated);
      setSuccessMessage("Conta do Mercado Livre desconectada.");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        router.push("/admin/login");
        return;
      }
      setErrorMessage(
        error instanceof AdminApiError
          ? error.message
          : "Não foi possível desconectar do Mercado Livre."
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSavePreferences(nextQuestions: boolean, nextMessages: boolean) {
    setAutoReplyQuestions(nextQuestions);
    setAutoReplyMessages(nextMessages);
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updated = await updateTenantMercadoLivre(tenantId, {
        autoReplyQuestions: nextQuestions,
        autoReplyMessages: nextMessages
      });
      setIntegration(updated);
      setSuccessMessage("Preferências do Mercado Livre salvas.");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        router.push("/admin/login");
        return;
      }
      setErrorMessage(
        error instanceof AdminApiError
          ? error.message
          : "Não foi possível salvar as preferências do Mercado Livre."
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="mercadolivre-title">
      <div className="admin-card-header">
        <div>
          <h2 id="mercadolivre-title" className="admin-card-title">
            Mercado Livre
          </h2>
          <p className="admin-card-subtitle">
            Responda automaticamente perguntas nos anúncios (sem links/contatos) e mensagens pós-venda.
          </p>
        </div>
        <span
          className={`admin-status-badge ${
            isConnected ? "admin-status-active" : "admin-status-inactive"
          }`}
        >
          {isConnected ? "Conectado" : "Desconectado"}
        </span>
      </div>

      {isConnected && (integration?.sellerNickname || integration?.sellerId) ? (
        <p className="admin-list-meta">
          Conta conectada:{" "}
          <strong>{integration.sellerNickname ?? integration.sellerId}</strong>
          {integration.sellerId ? ` (ID: ${integration.sellerId})` : ""}
        </p>
      ) : null}

      <div className="admin-form-actions">
        <button
          type="button"
          className="admin-button admin-button-primary"
          onClick={() => void handleConnect()}
          disabled={isConnecting || isSaving}
        >
          {isConnecting
            ? "Redirecionando..."
            : isConnected
              ? "Reconectar Mercado Livre"
              : "Conectar Mercado Livre"}
        </button>
        {isConnected ? (
          <button
            type="button"
            className="admin-button admin-button-secondary"
            onClick={() => void handleDisconnect()}
            disabled={isSaving}
          >
            Desconectar
          </button>
        ) : null}
      </div>

      {integration && !integration.oauthConfigured ? (
        <p className="admin-field-hint">
          OAuth do Mercado Livre ainda não configurado no servidor (MELI_CLIENT_ID / MELI_CLIENT_SECRET / MELI_REDIRECT_URI).
        </p>
      ) : null}

      <div className="admin-tools-list">
        <label className="admin-tool-item">
          <input
            type="checkbox"
            checked={autoReplyQuestions}
            onChange={(event) =>
              void handleSavePreferences(event.target.checked, autoReplyMessages)
            }
            disabled={isSaving}
          />
          <span className="admin-tool-info">
            <span className="admin-tool-name">
              Responder perguntas pré-venda automaticamente
            </span>
            <span className="admin-tool-desc">
              Usa a Base de Conhecimento com trava contra links, telefones e e-mails.
            </span>
          </span>
        </label>

        <label className="admin-tool-item">
          <input
            type="checkbox"
            checked={autoReplyMessages}
            onChange={(event) =>
              void handleSavePreferences(autoReplyQuestions, event.target.checked)
            }
            disabled={isSaving}
          />
          <span className="admin-tool-info">
            <span className="admin-tool-name">
              Responder mensagens pós-venda automaticamente
            </span>
            <span className="admin-tool-desc">
              Atende compradores na caixa de mensagens mantendo o histórico no painel.
            </span>
          </span>
        </label>
      </div>

      {errorMessage ? (
        <div className="admin-alert admin-alert-error" role="alert">
          {errorMessage}
        </div>
      ) : null}

      {successMessage ? (
        <div className="admin-alert admin-alert-success" role="status">
          {successMessage}
        </div>
      ) : null}
    </section>
  );
}
