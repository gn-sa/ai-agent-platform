"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  AdminApiError,
  createCalendarConnectLink,
  getCalendarConnectUrl,
  updateTenantCalendar
} from "@/services/admin-api";
import type { AdminTenantCalendar } from "@/types/admin";

interface TenantCalendarManagerProps {
  tenantId: string;
  initialCalendar: AdminTenantCalendar | null;
}

export function TenantCalendarManager({
  tenantId,
  initialCalendar
}: TenantCalendarManagerProps) {
  const router = useRouter();
  const [calendar, setCalendar] = useState<AdminTenantCalendar | null>(initialCalendar);
  const [calendarId, setCalendarId] = useState(initialCalendar?.calendarId ?? "primary");
  const [businessHoursStart, setBusinessHoursStart] = useState(
    initialCalendar?.businessHoursStart ?? "09:00"
  );
  const [businessHoursEnd, setBusinessHoursEnd] = useState(
    initialCalendar?.businessHoursEnd ?? "18:00"
  );
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(
    String(initialCalendar?.slotDurationMinutes ?? 30)
  );
  const [timezone, setTimezone] = useState(
    initialCalendar?.timezone ?? "America/Sao_Paulo"
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isGeneratingLink, setIsGeneratingLink] = useState(false);
  const [generatedClientLink, setGeneratedClientLink] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isConnected = calendar?.status === "connected";

  async function handleConnectGoogle() {
    setIsConnecting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const url = await getCalendarConnectUrl(tenantId);
      window.location.href = url;
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        router.push("/admin/login");
        return;
      }
      setErrorMessage(
        error instanceof AdminApiError
          ? error.message
          : "Não foi possível iniciar a conexão com o Google Agenda."
      );
      setIsConnecting(false);
    }
  }

  async function handleGenerateClientLink() {
    setIsGeneratingLink(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const { url } = await createCalendarConnectLink(tenantId);
      setGeneratedClientLink(url);

      let copied = false;
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(url);
          copied = true;
        } catch {
          copied = false;
        }
      }

      setSuccessMessage(
        copied
          ? "Link exclusivo para o cliente copiado para a área de transferência (válido por 72h)."
          : "Link exclusivo gerado (válido por 72h). Copie o endereço abaixo e envie ao cliente."
      );
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        router.push("/admin/login");
        return;
      }
      setErrorMessage(
        error instanceof AdminApiError
          ? error.message
          : "Não foi possível gerar o link para o cliente."
      );
    } finally {
      setIsGeneratingLink(false);
    }
  }

  async function handleDisconnect() {
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updated = await updateTenantCalendar(tenantId, {
        status: "disconnected"
      });
      setCalendar(updated);
      setSuccessMessage("Google Agenda desconectada.");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        router.push("/admin/login");
        return;
      }
      setErrorMessage(
        error instanceof AdminApiError
          ? error.message
          : "Não foi possível desconectar a agenda."
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSaveConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updated = await updateTenantCalendar(tenantId, {
        calendarId: calendarId.trim() || "primary",
        businessHoursStart,
        businessHoursEnd,
        slotDurationMinutes: Number(slotDurationMinutes) || 30,
        timezone: timezone.trim() || "America/Sao_Paulo"
      });
      setCalendar(updated);
      setSuccessMessage("Configurações da agenda salvas com sucesso.");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        router.push("/admin/login");
        return;
      }
      setErrorMessage(
        error instanceof AdminApiError
          ? error.message
          : "Não foi possível salvar as configurações da agenda."
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="google-calendar-title">
      <div className="admin-card-header">
        <div>
          <h2 id="google-calendar-title" className="admin-card-title">
            Google Agenda &amp; Meet
          </h2>
          <p className="admin-card-subtitle">
            Conecte uma conta Google para o agente consultar horários livres e gerar links do Google Meet.
          </p>
        </div>
        <span
          className={`admin-status-badge ${
            isConnected ? "admin-status-active" : "admin-status-inactive"
          }`}
        >
          {isConnected ? "Conectada" : "Desconectada"}
        </span>
      </div>

      <div className="admin-form-actions">
        <button
          type="button"
          className="admin-button admin-button-primary"
          onClick={() => void handleConnectGoogle()}
          disabled={isConnecting || isSaving}
        >
          {isConnecting
            ? "Redirecionando..."
            : isConnected
              ? "Reconectar Google Agenda"
              : "Conectar Google Agenda"}
        </button>
        <button
          type="button"
          className="admin-button admin-button-secondary"
          onClick={() => void handleGenerateClientLink()}
          disabled={isGeneratingLink || isConnecting || isSaving}
        >
          {isGeneratingLink ? "Gerando link..." : "Gerar link para o cliente"}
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

      {generatedClientLink ? (
        <div className="admin-field" style={{ marginTop: "0.75rem" }}>
          <label htmlFor="client-connect-link" className="admin-label">
            Link exclusivo de autoatendimento (72h)
          </label>
          <input
            id="client-connect-link"
            type="text"
            className="admin-input"
            readOnly
            value={generatedClientLink}
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : null}

      {calendar && !calendar.oauthConfigured ? (
        <p className="admin-field-hint">
          OAuth do Google ainda não configurado no servidor (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI).
        </p>
      ) : null}

      <form className="admin-form" onSubmit={handleSaveConfig} noValidate>
        <div className="admin-form-row">
          <div className="admin-field">
            <label htmlFor="calendar-id" className="admin-label">
              ID da Agenda
            </label>
            <input
              id="calendar-id"
              type="text"
              className="admin-input"
              value={calendarId}
              onChange={(event) => setCalendarId(event.target.value)}
              disabled={isSaving}
            />
          </div>

          <div className="admin-field">
            <label htmlFor="calendar-timezone" className="admin-label">
              Fuso horário
            </label>
            <input
              id="calendar-timezone"
              type="text"
              className="admin-input"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
              disabled={isSaving}
            />
          </div>
        </div>

        <div className="admin-form-row">
          <div className="admin-field">
            <label htmlFor="calendar-hours-start" className="admin-label">
              Início do expediente
            </label>
            <input
              id="calendar-hours-start"
              type="time"
              className="admin-input"
              value={businessHoursStart}
              onChange={(event) => setBusinessHoursStart(event.target.value)}
              disabled={isSaving}
            />
          </div>

          <div className="admin-field">
            <label htmlFor="calendar-hours-end" className="admin-label">
              Fim do expediente
            </label>
            <input
              id="calendar-hours-end"
              type="time"
              className="admin-input"
              value={businessHoursEnd}
              onChange={(event) => setBusinessHoursEnd(event.target.value)}
              disabled={isSaving}
            />
          </div>

          <div className="admin-field">
            <label htmlFor="calendar-slot-duration" className="admin-label">
              Duração do slot (min)
            </label>
            <select
              id="calendar-slot-duration"
              className="admin-select"
              value={slotDurationMinutes}
              onChange={(event) => setSlotDurationMinutes(event.target.value)}
              disabled={isSaving}
            >
              <option value="15">15 minutos</option>
              <option value="30">30 minutos</option>
              <option value="45">45 minutos</option>
              <option value="60">60 minutos</option>
            </select>
          </div>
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

        <div className="admin-form-actions">
          <button
            type="submit"
            className="admin-button admin-button-secondary"
            disabled={isSaving}
          >
            {isSaving ? "Salvando..." : "Salvar horários da agenda"}
          </button>
        </div>
      </form>
    </section>
  );
}
