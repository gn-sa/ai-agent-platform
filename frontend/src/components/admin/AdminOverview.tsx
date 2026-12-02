import Link from "next/link";
import type { AdminModelCatalogItem, AdminTenant } from "@/types/admin";

interface AdminOverviewProps {
  tenants: AdminTenant[];
  models: AdminModelCatalogItem[];
  backendError: string | null;
}

export function AdminOverview({ tenants, models, backendError }: AdminOverviewProps) {
  const activeTenantsCount = tenants.filter((t) => t.status === "active").length;
  const availableModelsCount = models.filter((m) => m.available).length;

  return (
    <div className="admin-container">
      <div className="admin-page-header">
        <h1 className="admin-page-title">Visão Geral</h1>
        <p className="admin-page-subtitle">
          Resumo somente leitura dos clientes cadastrados e modelos de IA disponíveis.
        </p>
      </div>

      {backendError ? (
        <div className="admin-alert admin-alert-error" role="alert">
          {backendError}
        </div>
      ) : null}

      <section className="admin-stats-grid" aria-label="Indicadores da plataforma">
        <div className="admin-stat-card">
          <span className="admin-stat-label">Tenants cadastrados</span>
          <strong className="admin-stat-value">{tenants.length}</strong>
        </div>
        <div className="admin-stat-card">
          <span className="admin-stat-label">Tenants ativos</span>
          <strong className="admin-stat-value">{activeTenantsCount}</strong>
        </div>
        <div className="admin-stat-card">
          <span className="admin-stat-label">Modelos disponíveis</span>
          <strong className="admin-stat-value">
            {availableModelsCount} / {models.length}
          </strong>
        </div>
      </section>

      <div className="admin-sections-grid">
        <section className="admin-card" aria-labelledby="tenants-section-title">
          <div className="admin-card-header">
            <h2 id="tenants-section-title" className="admin-card-title">
              Tenants cadastrados
            </h2>
          </div>

          {tenants.length === 0 ? (
            <p className="admin-empty-text">
              {backendError
                ? "Não foi possível carregar os tenants."
                : "Nenhum tenant cadastrado até o momento."}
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
                      href={`/admin/tenants/${encodeURIComponent(tenant.id)}`}
                      className="admin-link"
                    >
                      Gerenciar
                    </Link>
                    <Link
                      href={`/chat/${encodeURIComponent(tenant.slug)}`}
                      className="admin-link"
                    >
                      Abrir chat
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="admin-card" aria-labelledby="models-section-title">
          <div className="admin-card-header">
            <h2 id="models-section-title" className="admin-card-title">
              Modelos de IA
            </h2>
          </div>

          {models.length === 0 ? (
            <p className="admin-empty-text">
              {backendError
                ? "Não foi possível carregar os modelos."
                : "Nenhum modelo registrado."}
            </p>
          ) : (
            <ul className="admin-list">
              {models.map((model) => (
                <li key={model.id} className="admin-list-item">
                  <div className="admin-list-main">
                    <span className="admin-list-title">{model.id}</span>
                    <span className="admin-list-meta">Provider: {model.provider}</span>
                  </div>
                  <span
                    className={`admin-status-badge ${
                      model.available ? "admin-status-active" : "admin-status-inactive"
                    }`}
                  >
                    {model.available ? "Disponível" : "Indisponível"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
