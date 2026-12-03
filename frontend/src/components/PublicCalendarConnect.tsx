"use client";

import { useEffect, useState } from "react";
import {
  CalendarConnectApiError,
  createPublicCalendarOAuthUrl,
  getPublicCalendarConnectStatus,
  type PublicCalendarConnectStatus
} from "@/services/calendar-connect-api";

interface PublicCalendarConnectProps {
  slug: string;
  token?: string;
  oauthStatus?: string;
}

export function PublicCalendarConnect({
  slug,
  token,
  oauthStatus
}: PublicCalendarConnectProps) {
  const [statusData, setStatusData] = useState<PublicCalendarConnectStatus | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(token));
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(
    token
      ? null
      : "Link incompleto ou inválido. Solicite um novo link de conexão ao administrador."
  );
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      return;
    }

    let active = true;
    setIsLoading(true);
    setTokenError(null);

    getPublicCalendarConnectStatus(slug, token)
      .then((data) => {
        if (!active) {
          return;
        }
        setStatusData(data);
      })
      .catch((error) => {
        if (!active) {
          return;
        }
        if (error instanceof CalendarConnectApiError && (error.status === 401 || error.status === 404)) {
          setTokenError(
            "Este link de conexão é inválido ou expirou. Solicite um novo link ao administrador."
          );
          return;
        }
        setTokenError(
          "Não foi possível carregar os dados de conexão no momento. Tente novamente ou solicite um novo link ao administrador."
        );
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [slug, token]);

  async function handleConnectGoogle() {
    if (!token) {
      return;
    }

    setIsRedirecting(true);
    setActionError(null);

    try {
      const oauthUrl = await createPublicCalendarOAuthUrl(slug, token);
      window.location.href = oauthUrl;
    } catch (error) {
      setActionError(
        error instanceof CalendarConnectApiError
          ? error.message
          : "Não foi possível iniciar a autorização com o Google."
      );
      setIsRedirecting(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1.5rem",
        background: "#f4f6f8"
      }}
    >
      <section
        className="admin-card"
        style={{
          width: "100%",
          maxWidth: "520px",
          margin: 0
        }}
        aria-labelledby="client-calendar-connect-title"
      >
        <div className="admin-card-header">
          <div>
            <h1 id="client-calendar-connect-title" className="admin-card-title">
              Conexão com Google Calendar
            </h1>
            <p className="admin-card-subtitle">
              Portal seguro para vincular sua agenda Google ao atendimento automático.
            </p>
          </div>
          {statusData ? (
            <span
              className={`admin-status-badge ${
                statusData.connected ? "admin-status-active" : "admin-status-inactive"
              }`}
            >
              {statusData.connected ? "Conectada" : "Pendente"}
            </span>
          ) : null}
        </div>

        {isLoading ? (
          <p className="admin-card-subtitle">Validando link de acesso...</p>
        ) : tokenError ? (
          <div className="admin-alert admin-alert-error" role="alert">
            {tokenError}
          </div>
        ) : statusData ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {oauthStatus === "connected" ? (
              <div className="admin-alert admin-alert-success" role="status">
                Google Calendar conectado com sucesso! Sua agenda já está pronta para
                agendamentos automáticos com link do Google Meet.
              </div>
            ) : null}

            {oauthStatus === "error" ? (
              <div className="admin-alert admin-alert-error" role="alert">
                Não foi possível concluir a autorização com o Google. Tente novamente
                clicando no botão abaixo.
              </div>
            ) : null}

            <div
              style={{
                padding: "0.875rem 1rem",
                borderRadius: "8px",
                background: "#f8fafc",
                border: "1px solid #e2e8f0"
              }}
            >
              <div style={{ fontSize: "0.85rem", color: "#64748b" }}>Empresa</div>
              <div style={{ fontSize: "1.05rem", fontWeight: 600, color: "#0f172a" }}>
                {statusData.tenantName}
              </div>
              <div style={{ fontSize: "0.85rem", color: "#475569", marginTop: "0.35rem" }}>
                Status atual:{" "}
                <strong>
                  {statusData.connected ? "Agenda conectada" : "Conexão pendente"}
                </strong>
              </div>
            </div>

            <div
              style={{
                padding: "0.875rem 1rem",
                borderRadius: "8px",
                background: "#f0f7ff",
                border: "1px solid #bfdbfe",
                color: "#1e3a5f",
                fontSize: "0.875rem",
                lineHeight: 1.5
              }}
              aria-labelledby="google-oauth-guide-title"
            >
              <div
                id="google-oauth-guide-title"
                style={{ fontWeight: 600, marginBottom: "0.45rem", color: "#0f172a" }}
              >
                Como autorizar na tela do Google
              </div>
              <ol
                style={{
                  margin: 0,
                  paddingLeft: "1.2rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.3rem"
                }}
              >
                <li>
                  Na próxima tela, o Google exibirá um aviso padrão de integração nova.
                </li>
                <li>
                  Clique em <strong>Avançado</strong> (no canto inferior esquerdo) e
                  depois em <strong>Acessar Atendimento &amp; Agenda IA</strong>.
                </li>
                <li>
                  Selecione as caixas de permissão do <strong>Google Agenda</strong> e
                  clique em <strong>Continuar</strong>.
                </li>
              </ol>
              <p
                style={{
                  margin: "0.55rem 0 0",
                  fontSize: "0.8rem",
                  color: "#475569"
                }}
              >
                O acesso é utilizado exclusivamente para consultar horários livres e
                criar agendamentos com link do Google Meet, podendo ser revogado a
                qualquer momento na sua Conta Google.
              </p>
            </div>

            {actionError ? (
              <div className="admin-alert admin-alert-error" role="alert">
                {actionError}
              </div>
            ) : null}

            <div className="admin-form-actions">
              <button
                type="button"
                className="admin-button admin-button-primary"
                onClick={() => void handleConnectGoogle()}
                disabled={isRedirecting}
              >
                {isRedirecting
                  ? "Redirecionando para o Google..."
                  : statusData.connected
                    ? "Reconectar conta Google"
                    : "Conectar Google Calendar"}
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}
