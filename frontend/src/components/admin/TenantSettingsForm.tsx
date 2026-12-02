"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AdminApiError, updateTenant } from "@/services/admin-api";
import type { AdminTenant, TenantStatus, UpdateTenantInput } from "@/types/admin";

interface TenantSettingsFormProps {
  tenant: AdminTenant;
}

export function TenantSettingsForm({ tenant }: TenantSettingsFormProps) {
  const router = useRouter();
  const [currentTenant, setCurrentTenant] = useState<AdminTenant>(tenant);
  const [name, setName] = useState(tenant.name);
  const [status, setStatus] = useState<TenantStatus>(tenant.status);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const trimmedName = name.trim();
  const hasChanges =
    trimmedName !== currentTenant.name || status !== currentTenant.status;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasChanges) {
      return;
    }

    if (trimmedName.length === 0) {
      setErrorMessage("O nome do tenant não pode ficar vazio.");
      setSuccessMessage(null);
      return;
    }

    const payload: UpdateTenantInput = {
      ...(trimmedName !== currentTenant.name ? { name: trimmedName } : {}),
      ...(status !== currentTenant.status ? { status } : {})
    };

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const updated = await updateTenant(currentTenant.id, payload);
      setCurrentTenant(updated);
      setName(updated.name);
      setStatus(updated.status);
      setSuccessMessage("Dados do tenant atualizados com sucesso.");
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          router.push("/admin/login");
          return;
        }
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Não foi possível atualizar o tenant.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="tenant-settings-title">
      <div className="admin-card-header">
        <h2 id="tenant-settings-title" className="admin-card-title">
          Dados do Tenant
        </h2>
        <Link
          href={`/chat/${encodeURIComponent(currentTenant.slug)}`}
          className="admin-link"
        >
          Abrir chat público
        </Link>
      </div>

      <form className="admin-form" onSubmit={handleSubmit} noValidate>
        <div className="admin-form-row">
          <div className="admin-field">
            <label htmlFor="tenant-detail-name" className="admin-label">
              Nome
            </label>
            <input
              id="tenant-detail-name"
              name="name"
              type="text"
              className="admin-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="admin-field">
            <label htmlFor="tenant-detail-status" className="admin-label">
              Status
            </label>
            <select
              id="tenant-detail-status"
              name="status"
              className="admin-select"
              value={status}
              onChange={(event) => setStatus(event.target.value as TenantStatus)}
              disabled={isSubmitting}
            >
              <option value="active">Ativo</option>
              <option value="inactive">Inativo</option>
            </select>
          </div>
        </div>

        <div className="admin-field">
          <label htmlFor="tenant-detail-slug" className="admin-label">
            Slug (somente leitura)
          </label>
          <input
            id="tenant-detail-slug"
            type="text"
            className="admin-input admin-input-readonly"
            value={currentTenant.slug}
            readOnly
            disabled
          />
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
            className="admin-button admin-button-primary"
            disabled={!hasChanges || isSubmitting}
          >
            {isSubmitting ? "Salvando..." : "Salvar alterações"}
          </button>
        </div>
      </form>
    </section>
  );
}
