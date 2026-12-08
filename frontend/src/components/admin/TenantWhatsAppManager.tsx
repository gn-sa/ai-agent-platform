"use client";

import { useState, type FormEvent } from "react";
import { AdminApiError, updateTenantWhatsAppConfig } from "@/services/admin-api";
import type {
  AdminTenantWhatsAppConfig,
  WhatsAppProviderType
} from "@/types/admin";

interface TenantWhatsAppManagerProps {
  tenantId: string;
  tenantSlug: string;
  initialConfig: AdminTenantWhatsAppConfig | null;
}

const DEFAULT_CONFIG: AdminTenantWhatsAppConfig = {
  provider: "NONE",
  debounceMs: 4000,
  humanTakeoverMinutes: 45,
  ignoredPhones: [],
  ignoreGroups: true
};

export function TenantWhatsAppManager({
  tenantId,
  tenantSlug,
  initialConfig
}: TenantWhatsAppManagerProps) {
  const base = initialConfig ?? DEFAULT_CONFIG;
  const [provider, setProvider] = useState<WhatsAppProviderType>(base.provider);
  const [debounceMs, setDebounceMs] = useState<number>(base.debounceMs ?? 4000);
  const [humanTakeoverMinutes, setHumanTakeoverMinutes] = useState<number>(
    base.humanTakeoverMinutes ?? 45
  );
  const [ignoredPhones, setIgnoredPhones] = useState<string[]>(base.ignoredPhones ?? []);
  const [newIgnoredPhone, setNewIgnoredPhone] = useState("");
  const [ignoreGroups, setIgnoreGroups] = useState<boolean>(base.ignoreGroups ?? true);

  const [metaPhoneNumberId, setMetaPhoneNumberId] = useState(
    base.metaPhoneNumberId ?? ""
  );
  const [metaAccessToken, setMetaAccessToken] = useState(base.metaAccessToken ?? "");
  const [metaVerifyToken, setMetaVerifyToken] = useState(base.metaVerifyToken ?? "");
  const [metaAppSecret, setMetaAppSecret] = useState(base.metaAppSecret ?? "");

  const [evolutionBaseUrl, setEvolutionBaseUrl] = useState(base.evolutionBaseUrl ?? "");
  const [evolutionApiKey, setEvolutionApiKey] = useState(base.evolutionApiKey ?? "");
  const [evolutionInstanceName, setEvolutionInstanceName] = useState(
    base.evolutionInstanceName ?? ""
  );

  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const backendBase =
    typeof window !== "undefined"
      ? (process.env.NEXT_PUBLIC_API_URL ?? window.location.origin).replace(/\/+$/, "")
      : "";

  const webhookPath =
    provider === "META_CLOUD"
      ? `/api/webhooks/whatsapp/meta/${tenantSlug}`
      : provider === "EVOLUTION"
        ? `/api/webhooks/whatsapp/evolution/${tenantSlug}`
        : "";
  const webhookUrl = webhookPath ? `${backendBase}${webhookPath}` : "";

  async function handleCopyWebhookUrl() {
    if (!webhookUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard API may be unavailable in test environments.
    }
  }

  function handleAddIgnoredPhone() {
    const trimmed = newIgnoredPhone.trim();
    if (!trimmed) {
      return;
    }
    const digits = trimmed.replace(/\D+/g, "");
    if (!digits) {
      return;
    }
    const normalized =
      digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
    if (!ignoredPhones.includes(normalized)) {
      setIgnoredPhones((prev) => [...prev, normalized]);
    }
    setNewIgnoredPhone("");
  }

  function handleRemoveIgnoredPhone(phone: string) {
    setIgnoredPhones((prev) => prev.filter((item) => item !== phone));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const includeSecretIfUpdated = (value: string): string | undefined => {
        const trimmed = value.trim();
        if (!trimmed || trimmed.startsWith("••••") || trimmed.startsWith("****")) {
          return undefined;
        }
        return trimmed;
      };

      const nextMetaAccessToken = includeSecretIfUpdated(metaAccessToken);
      const nextMetaVerifyToken = includeSecretIfUpdated(metaVerifyToken);
      const nextMetaAppSecret = includeSecretIfUpdated(metaAppSecret);
      const nextEvolutionApiKey = includeSecretIfUpdated(evolutionApiKey);

      const saved = await updateTenantWhatsAppConfig(tenantId, {
        provider,
        debounceMs,
        humanTakeoverMinutes,
        ignoredPhones,
        ignoreGroups,
        ...(provider === "META_CLOUD"
          ? {
              metaPhoneNumberId: metaPhoneNumberId.trim(),
              ...(nextMetaAccessToken ? { metaAccessToken: nextMetaAccessToken } : {}),
              ...(nextMetaVerifyToken ? { metaVerifyToken: nextMetaVerifyToken } : {}),
              ...(nextMetaAppSecret ? { metaAppSecret: nextMetaAppSecret } : {})
            }
          : {}),
        ...(provider === "EVOLUTION"
          ? {
              evolutionBaseUrl: evolutionBaseUrl.trim(),
              ...(nextEvolutionApiKey ? { evolutionApiKey: nextEvolutionApiKey } : {}),
              evolutionInstanceName: evolutionInstanceName.trim()
            }
          : {})
      });

      setProvider(saved.provider);
      setDebounceMs(saved.debounceMs);
      setHumanTakeoverMinutes(saved.humanTakeoverMinutes);
      setIgnoredPhones(saved.ignoredPhones ?? []);
      setIgnoreGroups(saved.ignoreGroups ?? true);
      setMetaPhoneNumberId(saved.metaPhoneNumberId ?? "");
      setMetaAccessToken(saved.metaAccessToken ?? "");
      setMetaVerifyToken(saved.metaVerifyToken ?? "");
      setMetaAppSecret(saved.metaAppSecret ?? "");
      setEvolutionBaseUrl(saved.evolutionBaseUrl ?? "");
      setEvolutionApiKey(saved.evolutionApiKey ?? "");
      setEvolutionInstanceName(saved.evolutionInstanceName ?? "");
      setSuccessMessage("Configuração de WhatsApp salva com sucesso.");
    } catch (error) {
      if (error instanceof AdminApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Não foi possível salvar a configuração de WhatsApp.");
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2 className="admin-section-title">Integração WhatsApp (Multi-Provider)</h2>
          <p className="admin-muted">
            Conecte este tenant via API Oficial da Meta ou gateway Evolution API (QR Code),
            com suporte a transcrição de áudio, debounce e pausa por atendimento humano.
          </p>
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

      <form className="admin-form" onSubmit={handleSubmit}>
        <div className="admin-field">
          <label htmlFor="whatsapp-provider" className="admin-label">
            Provedor WhatsApp
          </label>
          <select
            id="whatsapp-provider"
            className="admin-select"
            value={provider}
            onChange={(e) => setProvider(e.target.value as WhatsAppProviderType)}
          >
            <option value="NONE">Nenhum</option>
            <option value="META_CLOUD">API Oficial Meta</option>
            <option value="EVOLUTION">Evolution API</option>
          </select>
        </div>

        {provider !== "NONE" ? (
          <>
            <div className="admin-field">
              <label htmlFor="whatsapp-debounce-ms" className="admin-label">
                Janela de Debounce (ms)
              </label>
              <input
                id="whatsapp-debounce-ms"
                type="number"
                min={0}
                max={60000}
                className="admin-input"
                value={debounceMs}
                onChange={(e) => setDebounceMs(Number(e.target.value) || 0)}
              />
            </div>

            <div className="admin-field">
              <label htmlFor="whatsapp-takeover-minutes" className="admin-label">
                Pausa por Intervenção Humana (minutos)
              </label>
              <input
                id="whatsapp-takeover-minutes"
                type="number"
                min={1}
                max={1440}
                className="admin-input"
                value={humanTakeoverMinutes}
                onChange={(e) => setHumanTakeoverMinutes(Number(e.target.value) || 45)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-checkbox-label">
                <input
                  type="checkbox"
                  checked={ignoreGroups}
                  onChange={(e) => setIgnoreGroups(e.target.checked)}
                />{" "}
                Ignorar mensagens de grupos (@g.us)
              </label>
            </div>

            <div className="admin-field">
              <label htmlFor="whatsapp-ignored-phone-input" className="admin-label">
                Números Ignorados (não acionar IA)
              </label>
              <p className="admin-muted">
                Números cadastrados aqui nunca consomem tokens do Gemini nem recebem
                respostas automáticas.
              </p>
              <div className="admin-inline-actions">
                <input
                  id="whatsapp-ignored-phone-input"
                  type="text"
                  className="admin-input"
                  placeholder="Ex: 11999999999 ou +55 11 99999-9999"
                  value={newIgnoredPhone}
                  onChange={(e) => setNewIgnoredPhone(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddIgnoredPhone();
                    }
                  }}
                />
                <button
                  type="button"
                  className="admin-button admin-button-secondary"
                  onClick={handleAddIgnoredPhone}
                >
                  Adicionar
                </button>
              </div>
              {ignoredPhones.length > 0 ? (
                <ul className="admin-tag-list">
                  {ignoredPhones.map((phone) => (
                    <li key={phone} className="admin-tag-item">
                      <span>{phone}</span>
                      <button
                        type="button"
                        className="admin-button admin-button-secondary"
                        onClick={() => handleRemoveIgnoredPhone(phone)}
                        aria-label={`Remover ${phone}`}
                      >
                        Remover
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </>
        ) : null}

        {provider === "META_CLOUD" ? (
          <>
            <div className="admin-field">
              <label htmlFor="meta-phone-number-id" className="admin-label">
                Phone Number ID (Meta)
              </label>
              <input
                id="meta-phone-number-id"
                type="text"
                className="admin-input"
                placeholder="Ex: 123456789012345"
                value={metaPhoneNumberId}
                onChange={(e) => setMetaPhoneNumberId(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label htmlFor="meta-access-token" className="admin-label">
                Access Token (Meta)
              </label>
              <input
                id="meta-access-token"
                type="password"
                className="admin-input"
                placeholder="Token permanente ou temporário"
                value={metaAccessToken}
                onChange={(e) => setMetaAccessToken(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label htmlFor="meta-verify-token" className="admin-label">
                Verify Token (Meta Webhook)
              </label>
              <input
                id="meta-verify-token"
                type="text"
                className="admin-input"
                placeholder="Token de verificação do webhook"
                value={metaVerifyToken}
                onChange={(e) => setMetaVerifyToken(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label htmlFor="meta-app-secret" className="admin-label">
                App Secret (opcional, para assinatura)
              </label>
              <input
                id="meta-app-secret"
                type="password"
                className="admin-input"
                placeholder="App Secret do aplicativo Meta"
                value={metaAppSecret}
                onChange={(e) => setMetaAppSecret(e.target.value)}
              />
            </div>
          </>
        ) : null}

        {provider === "EVOLUTION" ? (
          <>
            <div className="admin-field">
              <label htmlFor="evolution-base-url" className="admin-label">
                URL Base da Evolution API
              </label>
              <input
                id="evolution-base-url"
                type="url"
                className="admin-input"
                placeholder="https://evolution.suaempresa.com"
                value={evolutionBaseUrl}
                onChange={(e) => setEvolutionBaseUrl(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label htmlFor="evolution-api-key" className="admin-label">
                API Key (Evolution)
              </label>
              <input
                id="evolution-api-key"
                type="password"
                className="admin-input"
                placeholder="Global ou Instance API Key"
                value={evolutionApiKey}
                onChange={(e) => setEvolutionApiKey(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label htmlFor="evolution-instance-name" className="admin-label">
                Nome da Instância
              </label>
              <input
                id="evolution-instance-name"
                type="text"
                className="admin-input"
                placeholder="Ex: clinica-principal"
                value={evolutionInstanceName}
                onChange={(e) => setEvolutionInstanceName(e.target.value)}
              />
            </div>
          </>
        ) : null}

        {webhookUrl ? (
          <div className="admin-field">
            <label htmlFor="whatsapp-webhook-url" className="admin-label">
              URL de Webhook
            </label>
            <div className="admin-inline-actions">
              <input
                id="whatsapp-webhook-url"
                type="text"
                readOnly
                className="admin-input"
                value={webhookUrl}
              />
              <button
                type="button"
                className="admin-button admin-button-secondary"
                onClick={handleCopyWebhookUrl}
              >
                {copiedUrl ? "Copiado!" : "Copiar URL"}
              </button>
            </div>
          </div>
        ) : null}

        <div className="admin-form-actions">
          <button type="submit" className="admin-button" disabled={isSaving}>
            {isSaving ? "Salvando..." : "Salvar Configuração WhatsApp"}
          </button>
        </div>
      </form>
    </section>
  );
}
