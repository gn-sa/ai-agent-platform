"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AdminApiError, upsertTenantChannel } from "@/services/admin-api";
import type {
  AdminChannelConnection,
  AdminChannelProvider,
  AdminChannelStatus
} from "@/types/admin";

interface TenantChannelsManagerProps {
  tenantId: string;
  tenantSlug: string;
  initialChannels: AdminChannelConnection[];
}

type SupportedChannelType = "instagram" | "telegram";

interface ChannelFormState {
  provider: AdminChannelProvider;
  status: AdminChannelStatus;
  verifyToken: string;
  accessToken: string;
  hasAccessToken: boolean;
  externalAccountId: string;
  apiBaseUrl: string;
  isSaving: boolean;
  error: string | null;
  success: string | null;
}

function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

function defaultProviderForChannel(channel: SupportedChannelType): AdminChannelProvider {
  switch (channel) {
    case "instagram":
      return "meta";
    case "telegram":
      return "telegram";
  }
}

function buildInitialState(
  channel: SupportedChannelType,
  initialChannels: AdminChannelConnection[]
): ChannelFormState {
  const existing = initialChannels.find((c) => c.channel === channel);
  return {
    provider: existing?.provider ?? defaultProviderForChannel(channel),
    status: existing?.status ?? "inactive",
    verifyToken: existing?.verifyToken ?? "",
    accessToken: "",
    hasAccessToken: existing?.hasAccessToken ?? false,
    externalAccountId: existing?.externalAccountId ?? "",
    apiBaseUrl: existing?.apiBaseUrl ?? "",
    isSaving: false,
    error: null,
    success: null
  };
}

const CHANNEL_LABELS: Record<SupportedChannelType, string> = {
  instagram: "Instagram",
  telegram: "Telegram"
};

export function TenantChannelsManager({
  tenantId,
  tenantSlug,
  initialChannels
}: TenantChannelsManagerProps) {
  const router = useRouter();
  const [forms, setForms] = useState<Record<SupportedChannelType, ChannelFormState>>({
    instagram: buildInitialState("instagram", initialChannels),
    telegram: buildInitialState("telegram", initialChannels)
  });
  const [copiedChannel, setCopiedChannel] = useState<SupportedChannelType | null>(null);

  const apiBaseUrl = getApiBaseUrl();

  function updateField<K extends keyof ChannelFormState>(
    channel: SupportedChannelType,
    field: K,
    value: ChannelFormState[K]
  ) {
    setForms((prev) => ({
      ...prev,
      [channel]: {
        ...prev[channel],
        [field]: value
      }
    }));
  }

  async function handleCopyWebhook(channel: SupportedChannelType, url: string) {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      setCopiedChannel(channel);
      setTimeout(() => setCopiedChannel(null), 2500);
    } catch {
      setCopiedChannel(null);
    }
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
    channel: SupportedChannelType
  ) {
    event.preventDefault();
    const state = forms[channel];

    setForms((prev) => ({
      ...prev,
      [channel]: { ...prev[channel], isSaving: true, error: null, success: null }
    }));

    try {
      const saved = await upsertTenantChannel(tenantId, channel, {
        provider: state.provider,
        status: state.status,
        verifyToken: state.verifyToken.trim() || null,
        ...(state.accessToken.trim().length > 0
          ? { accessToken: state.accessToken.trim() }
          : {}),
        externalAccountId: state.externalAccountId.trim() || null,
        apiBaseUrl: state.apiBaseUrl.trim() || null
      });

      setForms((prev) => ({
        ...prev,
        [channel]: {
          ...prev[channel],
          provider: saved.provider,
          status: saved.status,
          verifyToken: saved.verifyToken ?? "",
          accessToken: "",
          hasAccessToken: saved.hasAccessToken,
          externalAccountId: saved.externalAccountId ?? "",
          apiBaseUrl: saved.apiBaseUrl ?? "",
          isSaving: false,
          error: null,
          success: `Configuração de ${CHANNEL_LABELS[channel]} salva com sucesso.`
        }
      }));
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        router.push("/admin/login");
        return;
      }

      const message =
        error instanceof AdminApiError
          ? error.message
          : `Não foi possível salvar ${CHANNEL_LABELS[channel]}.`;

      setForms((prev) => ({
        ...prev,
        [channel]: {
          ...prev[channel],
          isSaving: false,
          error: message,
          success: null
        }
      }));
    }
  }

  const channelsOrder: SupportedChannelType[] = ["instagram", "telegram"];

  return (
    <section className="admin-card" aria-labelledby="channels-config-title">
      <div className="admin-card-header">
        <div>
          <h2 id="channels-config-title" className="admin-card-title">
            Canais de Atendimento (Webhooks)
          </h2>
          <p className="admin-card-subtitle">
            Conecte Instagram e Telegram ao agente deste tenant.
          </p>
        </div>
      </div>

      <div className="admin-channels-grid">
        {channelsOrder.map((channel) => {
          const state = forms[channel];
          const webhookUrl = `${apiBaseUrl}/api/webhooks/${channel}/${encodeURIComponent(tenantSlug)}`;

          return (
            <form
              key={channel}
              className="admin-channel-card"
              onSubmit={(event) => void handleSubmit(event, channel)}
              noValidate
            >
              <div className="admin-card-header">
                <h3 className="admin-card-title">{CHANNEL_LABELS[channel]}</h3>
                <span
                  className={`admin-status-badge ${
                    state.status === "active"
                      ? "admin-status-active"
                      : "admin-status-inactive"
                  }`}
                >
                  {state.status === "active" ? "Ativo" : "Inativo"}
                </span>
              </div>

              <div className="admin-field">
                <span className="admin-label">URL do Webhook</span>
                <div className="admin-webhook-row">
                  <code className="admin-webhook-url">{webhookUrl}</code>
                  <button
                    type="button"
                    className="admin-button admin-button-secondary"
                    onClick={() => void handleCopyWebhook(channel, webhookUrl)}
                  >
                    {copiedChannel === channel ? "Copiado!" : "Copiar"}
                  </button>
                </div>
              </div>

              <div className="admin-form-row">
                <div className="admin-field">
                  <label htmlFor={`${channel}-status`} className="admin-label">
                    Status
                  </label>
                  <select
                    id={`${channel}-status`}
                    className="admin-select"
                    value={state.status}
                    onChange={(event) =>
                      updateField(
                        channel,
                        "status",
                        event.target.value as AdminChannelStatus
                      )
                    }
                    disabled={state.isSaving}
                  >
                    <option value="active">Ativo</option>
                    <option value="inactive">Inativo</option>
                  </select>
                </div>
              </div>

              {channel !== "telegram" ? (
                <div className="admin-field">
                  <label htmlFor={`${channel}-account-id`} className="admin-label">
                    Instagram Account ID
                  </label>
                  <input
                    id={`${channel}-account-id`}
                    type="text"
                    className="admin-input"
                    value={state.externalAccountId}
                    onChange={(event) =>
                      updateField(channel, "externalAccountId", event.target.value)
                    }
                    disabled={state.isSaving}
                  />
                </div>
              ) : null}

              <div className="admin-field">
                <label htmlFor={`${channel}-verify-token`} className="admin-label">
                  {channel === "telegram"
                    ? "Secret Token (opcional)"
                    : "Verify Token (Webhook)"}
                </label>
                <input
                  id={`${channel}-verify-token`}
                  type="text"
                  className="admin-input"
                  value={state.verifyToken}
                  onChange={(event) =>
                    updateField(channel, "verifyToken", event.target.value)
                  }
                  disabled={state.isSaving}
                />
              </div>

              <div className="admin-field">
                <div className="admin-label-row">
                  <label htmlFor={`${channel}-access-token`} className="admin-label">
                    {channel === "telegram"
                      ? "Bot Token"
                      : "Access Token (Bearer)"}
                  </label>
                  {state.hasAccessToken ? (
                    <span className="admin-status-badge admin-status-active">
                      Token configurado
                    </span>
                  ) : null}
                </div>
                <input
                  id={`${channel}-access-token`}
                  type="password"
                  className="admin-input"
                  placeholder={
                    state.hasAccessToken
                      ? "Deixe em branco para manter o token atual"
                      : "Cole o token do canal"
                  }
                  value={state.accessToken}
                  onChange={(event) =>
                    updateField(channel, "accessToken", event.target.value)
                  }
                  disabled={state.isSaving}
                />
              </div>

              {state.error ? (
                <div className="admin-alert admin-alert-error" role="alert">
                  {state.error}
                </div>
              ) : null}

              {state.success ? (
                <div className="admin-alert admin-alert-success" role="status">
                  {state.success}
                </div>
              ) : null}

              <div className="admin-form-actions">
                <button
                  type="submit"
                  className="admin-button admin-button-primary"
                  disabled={state.isSaving}
                >
                  {state.isSaving
                    ? "Salvando..."
                    : `Salvar ${CHANNEL_LABELS[channel]}`}
                </button>
              </div>
            </form>
          );
        })}
      </div>
    </section>
  );
}
