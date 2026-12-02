"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AdminApiError, createTenant } from "@/services/admin-api";
import type { AdminTenant, TenantStatus } from "@/types/admin";

const SLUG_REGEX = /^[a-z0-9-]+$/;

export function normalizeSlug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

interface TenantsManagerProps {
  initialTenants: AdminTenant[];
  initialError: string | null;
}

export function TenantsManager({ initialTenants, initialError }: TenantsManagerProps) {
  const router = useRouter();
  const [tenants, setTenants] = useState<AdminTenant[]>(initialTenants);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
  const [status, setStatus] = useState<TenantStatus>("active");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdTenant, setCreatedTenant] = useState<AdminTenant | null>(null);

  function handleNameChange(value: string) {
    setName(value);
    if (!isSlugManuallyEdited) {
      setSlug(normalizeSlug(value));
    }
  }

  function handleSlugChange(value: string) {
    setIsSlugManuallyEdited(true);
    setSlug(value.toLowerCase());
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedSlug = slug.trim();

    if (trimmedName.length === 0) {
      setFormError("Informe o nome do tenant.");
      return;
    }

    if (trimmedSlug.length === 0 || !SLUG_REGEX.test(trimmedSlug)) {
      setFormError("O slug deve conter apenas letras minúsculas, números e hífens.");
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    setCreatedTenant(null);

    try {
      const created = await createTenant({
        name: trimmedName,
        slug: trimmedSlug,
        status
      });

      setTenants((prev) => [created, ...prev]);
      setCreatedTenant(created);
      setName("");
      setSlug("");
      setIsSlugManuallyEdited(false);
      setStatus("active");
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          router.push("/admin/login");
          return;
        }
        if (error.status === 409) {
          setFormError("Já existe um tenant cadastrado com este slug.");
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError("Não foi possível cadastrar o tenant. Tente novamente.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="admin-container">
      <div className="admin-page-header">
        <h1 className="admin-page-title">Tenants</h1>
        <p className="admin-page-subtitle">
          Cadastre novos clientes e gerencie seus dados e agentes de IA.
        </p>
      </div>

      {initialError ? (
        <div className="admin-alert admin-alert-error" role="alert">
          {initialError}
        </div>
      ) : null}

      <div className="admin-sections-grid">
        <section className="admin-card" aria-labelledby="new-tenant-title">
          <div className="admin-card-header">
            <h2 id="new-tenant-title" className="admin-card-title">
              Novo Tenant
            </h2>
          </div>

          <form className="admin-form" onSubmit={handleSubmit} noValidate>
            <div className="admin-field">
              <label htmlFor="tenant-name" className="admin-label">
                Nome
              </label>
              <input
                id="tenant-name"
                name="name"
                type="text"
                className="admin-input"
                placeholder="Ex.: Clínica Sorriso"
                value={name}
                onChange={(event) => handleNameChange(event.target.value)}
                disabled={isSubmitting}
                required
              />
            </div>

            <div className="admin-field">
              <label htmlFor="tenant-slug" className="admin-label">
                Slug
              </label>
              <input
                id="tenant-slug"
                name="slug"
                type="text"
                className="admin-input"
                placeholder="ex: clinica-sorriso"
                value={slug}
                onChange={(event) => handleSlugChange(event.target.value)}
                disabled={isSubmitting}
                required
              />
              <span className="admin-field-hint">
                Usado na URL do chat público (/chat/slug). Apenas letras minúsculas, números e hífens.
              </span>
            </div>

            <div className="admin-field">
              <label htmlFor="tenant-status" className="admin-label">
                Status
              </label>
              <select
                id="tenant-status"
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

            {formError ? (
              <div className="admin-alert admin-alert-error" role="alert">
                {formError}
              </div>
            ) : null}

            {createdTenant ? (
              <div className="admin-alert admin-alert-success" role="status">
                Tenant <strong>{createdTenant.name}</strong> cadastrado com sucesso.{" "}
                <Link
                  href={`/admin/tenants/${encodeURIComponent(createdTenant.id)}`}
                  className="admin-link"
                >
                  Gerenciar tenant
                </Link>
              </div>
            ) : null}

            <div className="admin-form-actions">
              <button
                type="submit"
                className="admin-button admin-button-primary"
                disabled={isSubmitting}
              >
                {isSubmitting ? "Cadastrando..." : "Criar Tenant"}
              </button>
            </div>
          </form>
        </section>

        <section className="admin-card" aria-labelledby="tenants-list-title">
          <div className="admin-card-header">
            <h2 id="tenants-list-title" className="admin-card-title">
              Tenants cadastrados ({tenants.length})
            </h2>
          </div>

          {tenants.length === 0 ? (
            <p className="admin-empty-text">
              {initialError
                ? "Não foi possível carregar os tenants."
                : "Nenhum tenant cadastrado até o momento. Use o formulário ao lado para criar o primeiro."}
            </p>
          ) : (
            <ul className="admin-list">
              {tenants.map((tenant) => (
                <li key={tenant.id} className="admin-list-item">
                  <div className="admin-list-main">
                    <span className="admin-list-title">{tenant.name}</span>
                    <span className="admin-list-meta">/{tenant.slug}</span>
                  </div>
                  <div className="admin-list-actions">
                    <span
                      className={`admin-status-badge ${
                        tenant.status === "active"
                          ? "admin-status-active"
                          : "admin-status-inactive"
                      }`}
                    >
                      {tenant.status === "active" ? "Ativo" : "Inativo"}
                    </span>
                    <Link
                      href={`/admin/conversations?tenantId=${encodeURIComponent(tenant.id)}`}
                      className="admin-link"
                    >
                      Conversas
                    </Link>
                    <Link
                      href={`/chat/${encodeURIComponent(tenant.slug)}`}
                      className="admin-link"
                    >
                      Abrir chat
                    </Link>
                    <Link
                      href={`/admin/tenants/${encodeURIComponent(tenant.id)}`}
                      className="admin-link"
                    >
                      Gerenciar
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
