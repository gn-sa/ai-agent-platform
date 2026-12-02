import Link from "next/link";
import type { AdminLeadSummary, AdminQualificationLevel } from "@/types/admin";

interface TenantLeadsCardProps {
  tenantId: string;
  leads: AdminLeadSummary[];
}

function formatDatePtBr(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }

  return date.toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  });
}

function formatQualificationLabel(level: AdminQualificationLevel): string {
  switch (level) {
    case "hot":
      return "Quente";
    case "warm":
      return "Morno";
    case "cold":
      return "Frio";
  }
}

export function TenantLeadsCard({ tenantId, leads }: TenantLeadsCardProps) {
  return (
    <section className="admin-card" aria-labelledby="leads-card-title">
      <div className="admin-card-header">
        <div>
          <h2 id="leads-card-title" className="admin-card-title">
            Leads Qualificados ({leads.length})
          </h2>
          <p className="admin-card-subtitle">
            Contatos registrados automaticamente pela ferramenta save_lead_summary.
          </p>
        </div>
        <Link
          href={`/admin/conversations?tenantId=${encodeURIComponent(tenantId)}`}
          className="admin-link"
        >
          Ver conversas
        </Link>
      </div>

      {leads.length === 0 ? (
        <p className="admin-empty-text">
          Nenhum lead qualificado registrado para este tenant até o momento.
        </p>
      ) : (
        <ul className="admin-list">
          {leads.map((lead) => (
            <li key={lead.id} className="admin-lead-item">
              <div className="admin-knowledge-header">
                <div className="admin-list-main">
                  <span className="admin-list-title">
                    {lead.contactName ?? "Contato sem nome"} — {lead.interest}
                  </span>
                  <span className="admin-list-meta">
                    {lead.contactInfo ? `${lead.contactInfo} • ` : ""}
                    Canal: {lead.channel} • {formatDatePtBr(lead.createdAt)}
                  </span>
                </div>
                <span
                  className={`admin-status-badge admin-lead-${lead.qualificationLevel}`}
                >
                  {formatQualificationLabel(lead.qualificationLevel)}
                </span>
              </div>
              <p className="admin-lead-summary">{lead.summary}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
