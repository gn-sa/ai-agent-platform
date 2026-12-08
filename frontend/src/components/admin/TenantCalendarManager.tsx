"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  AdminApiError,
  createCalendarConnectLink,
  getCalendarConnectUrl,
  updateTenantCalendar,
  updateTenantCalendarSchedule
} from "@/services/admin-api";
import type { AdminTenantCalendar, TenantScheduleConfig } from "@/types/admin";

interface TenantCalendarManagerProps {
  tenantId: string;
  initialCalendar: AdminTenantCalendar | null;
  initialSchedule?: TenantScheduleConfig | null;
}

const WEEKDAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 1, label: "Seg" },
  { value: 2, label: "Ter" },
  { value: 3, label: "Qua" },
  { value: 4, label: "Qui" },
  { value: 5, label: "Sex" },
  { value: 6, label: "Sáb" },
  { value: 0, label: "Dom" }
];

const BRAZIL_STATES = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO",
  "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR",
  "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"
];

export function TenantCalendarManager({
  tenantId,
  initialCalendar,
  initialSchedule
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
    initialSchedule?.timezone ?? initialCalendar?.timezone ?? "America/Sao_Paulo"
  );
  const [workingDays, setWorkingDays] = useState<number[]>(
    initialSchedule?.workingDays ?? [1, 2, 3, 4, 5]
  );
  const [lunchStart, setLunchStart] = useState(initialSchedule?.lunchStart ?? "");
  const [lunchEnd, setLunchEnd] = useState(initialSchedule?.lunchEnd ?? "");
  const [holidayState, setHolidayState] = useState(
    initialSchedule?.holidayState === null
      ? ""
      : (initialSchedule?.holidayState ?? "SP")
  );
  const [customBlockedDates, setCustomBlockedDates] = useState<string[]>(
    initialSchedule?.customBlockedDates ?? []
  );
  const [newBlockedDate, setNewBlockedDate] = useState("");
  const [minNoticeMinutes, setMinNoticeMinutes] = useState(
    String(initialSchedule?.minNoticeMinutes ?? 60)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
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

  function handleToggleWorkingDay(day: number) {
    setWorkingDays((prev) =>
      prev.includes(day) ? prev.filter((item) => item !== day) : [...prev, day]
    );
  }

  function handleAddBlockedDate() {
    const trimmed = newBlockedDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      setErrorMessage("Informe uma data válida no formato YYYY-MM-DD.");
      return;
    }
    setErrorMessage(null);
    setCustomBlockedDates((prev) =>
      prev.includes(trimmed) ? prev : [...prev, trimmed].sort()
    );
    setNewBlockedDate("");
  }

  function handleRemoveBlockedDate(dateToRemove: string) {
    setCustomBlockedDates((prev) => prev.filter((item) => item !== dateToRemove));
  }

  async function handleSaveScheduleRules(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (workingDays.length === 0) {
      setErrorMessage("Selecione pelo menos um dia de atendimento.");
      return;
    }

    setIsSavingSchedule(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const saved = await updateTenantCalendarSchedule(tenantId, {
        timezone: timezone.trim() || "America/Sao_Paulo",
        workingDays,
        startTime: businessHoursStart,
        endTime: businessHoursEnd,
        lunchStart: lunchStart.trim() ? lunchStart.trim() : null,
        lunchEnd: lunchEnd.trim() ? lunchEnd.trim() : null,
        holidayCountry: "BR",
        holidayState: holidayState.trim() ? holidayState.trim() : null,
        customBlockedDates,
        minNoticeMinutes: Math.max(0, Number(minNoticeMinutes) || 0)
      });
      setWorkingDays(saved.workingDays);
      setCustomBlockedDates(saved.customBlockedDates);
      setSuccessMessage("Regras de expediente, feriados e bloqueios salvas com sucesso.");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        router.push("/admin/login");
        return;
      }
      setErrorMessage(
        error instanceof AdminApiError
          ? error.message
          : "Não foi possível salvar as regras de expediente."
      );
    } finally {
      setIsSavingSchedule(false);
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
              ID da Google Agenda
            </label>
            <input
              id="calendar-id"
              type="text"
              className="admin-input"
              placeholder="primary"
              value={calendarId}
              onChange={(event) => setCalendarId(event.target.value)}
              disabled={isSaving}
            />
            <p className="admin-field-hint">
              Opcional: deixe <code>primary</code> para usar a agenda principal ou informe o ID de uma agenda secundária da mesma conta Google conectada (ex.: <code>...@group.calendar.google.com</code>).
            </p>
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
            disabled={isSaving || isSavingSchedule}
          >
            {isSaving ? "Salvando..." : "Salvar horários da agenda"}
          </button>
        </div>
      </form>

      <hr style={{ margin: "1.5rem 0", borderColor: "var(--admin-border, #e2e8f0)" }} />

      <form className="admin-form" onSubmit={handleSaveScheduleRules} noValidate>
        <h3 className="admin-card-title" style={{ fontSize: "1rem", marginBottom: "0.25rem" }}>
          Regras de Expediente, Feriados &amp; Bloqueios
        </h3>
        <p className="admin-card-subtitle" style={{ marginBottom: "0.75rem" }}>
          Impede agendamentos automáticos em fins de semana, feriados brasileiros e datas bloqueadas.
        </p>

        <div className="admin-field">
          <span className="admin-label">Dias de atendimento</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", marginTop: "0.25rem" }}>
            {WEEKDAY_OPTIONS.map((option) => (
              <label
                key={option.value}
                style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", cursor: "pointer" }}
              >
                <input
                  type="checkbox"
                  checked={workingDays.includes(option.value)}
                  onChange={() => handleToggleWorkingDay(option.value)}
                  disabled={isSavingSchedule}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="admin-form-row">
          <div className="admin-field">
            <label htmlFor="schedule-lunch-start" className="admin-label">
              Almoço (início opcional)
            </label>
            <input
              id="schedule-lunch-start"
              type="time"
              className="admin-input"
              value={lunchStart}
              onChange={(event) => setLunchStart(event.target.value)}
              disabled={isSavingSchedule}
            />
          </div>

          <div className="admin-field">
            <label htmlFor="schedule-lunch-end" className="admin-label">
              Almoço (fim opcional)
            </label>
            <input
              id="schedule-lunch-end"
              type="time"
              className="admin-input"
              value={lunchEnd}
              onChange={(event) => setLunchEnd(event.target.value)}
              disabled={isSavingSchedule}
            />
          </div>

          <div className="admin-field">
            <label htmlFor="schedule-holiday-state" className="admin-label">
              Feriados estaduais (BR)
            </label>
            <select
              id="schedule-holiday-state"
              className="admin-select"
              value={holidayState}
              onChange={(event) => setHolidayState(event.target.value)}
              disabled={isSavingSchedule}
            >
              <option value="">Apenas feriados nacionais</option>
              {BRAZIL_STATES.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
          </div>

          <div className="admin-field">
            <label htmlFor="schedule-min-notice" className="admin-label">
              Antecedência mínima (min)
            </label>
            <input
              id="schedule-min-notice"
              type="number"
              min={0}
              max={10080}
              className="admin-input"
              value={minNoticeMinutes}
              onChange={(event) => setMinNoticeMinutes(event.target.value)}
              disabled={isSavingSchedule}
            />
          </div>
        </div>

        <div className="admin-field">
          <label htmlFor="schedule-blocked-date-input" className="admin-label">
            Datas bloqueadas extras (feriados municipais / recessos)
          </label>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <input
              id="schedule-blocked-date-input"
              type="date"
              className="admin-input"
              value={newBlockedDate}
              onChange={(event) => setNewBlockedDate(event.target.value)}
              disabled={isSavingSchedule}
              style={{ maxWidth: "200px" }}
            />
            <button
              type="button"
              className="admin-button admin-button-secondary"
              onClick={handleAddBlockedDate}
              disabled={isSavingSchedule || !newBlockedDate}
            >
              Adicionar data
            </button>
          </div>
          {customBlockedDates.length > 0 ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.5rem" }}>
              {customBlockedDates.map((blockedDate) => (
                <span
                  key={blockedDate}
                  className="admin-status-badge admin-status-inactive"
                  style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
                >
                  {blockedDate}
                  <button
                    type="button"
                    aria-label={`Remover ${blockedDate}`}
                    onClick={() => handleRemoveBlockedDate(blockedDate)}
                    disabled={isSavingSchedule}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontWeight: "bold",
                      padding: 0
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div className="admin-form-actions">
          <button
            type="submit"
            className="admin-button admin-button-primary"
            disabled={isSavingSchedule || isSaving}
          >
            {isSavingSchedule ? "Salvando regras..." : "Salvar regras de expediente"}
          </button>
        </div>
      </form>
    </section>
  );
}
