import Link from "next/link";
import { AgentConfigForm } from "@/components/admin/AgentConfigForm";
import { TenantCalendarManager } from "@/components/admin/TenantCalendarManager";
import { TenantChannelsManager } from "@/components/admin/TenantChannelsManager";
import { TenantEmbedSnippet } from "@/components/admin/TenantEmbedSnippet";
import { TenantKnowledgeManager } from "@/components/admin/TenantKnowledgeManager";
import { TenantLeadsCard } from "@/components/admin/TenantLeadsCard";
import { TenantMercadoLivreManager } from "@/components/admin/TenantMercadoLivreManager";
import { TenantSettingsForm } from "@/components/admin/TenantSettingsForm";
import { TenantWhatsAppManager } from "@/components/admin/TenantWhatsAppManager";
import {
  fetchAdminTenantDetailData,
  requireAdminServerSession
} from "@/lib/admin-backend";

export const dynamic = "force-dynamic";

interface AdminTenantDetailPageProps {
  params: Promise<{ tenantId: string }>;
}

export default async function AdminTenantDetailPage({
  params
}: AdminTenantDetailPageProps) {
  await requireAdminServerSession();
  const { tenantId } = await params;
  const data = await fetchAdminTenantDetailData(tenantId);

  if (data.notFound) {
    return (
      <div className="admin-container">
        <section className="admin-card">
          <h1 className="admin-page-title">Tenant não encontrado</h1>
          <p className="admin-page-subtitle">
            O identificador informado é inválido ou não corresponde a nenhum tenant cadastrado.
          </p>
          <div>
            <Link href="/admin/tenants" className="admin-link">
              Voltar para Tenants
            </Link>
          </div>
        </section>
      </div>
    );
  }

  if (data.backendError || !data.tenant) {
    return (
      <div className="admin-container">
        <div className="admin-alert admin-alert-error" role="alert">
          {data.backendError ?? "Não foi possível carregar os dados do tenant."}
        </div>
        <div>
          <Link href="/admin/tenants" className="admin-link">
            Voltar para Tenants
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-container">
      <div className="admin-page-header">
        <div className="admin-breadcrumb">
          <Link href="/admin/tenants" className="admin-link">
            ← Voltar para Tenants
          </Link>
          <Link
            href={`/admin/conversations?tenantId=${encodeURIComponent(data.tenant.id)}`}
            className="admin-link"
          >
            Conversas
          </Link>
        </div>
        <h1 className="admin-page-title">{data.tenant.name}</h1>
        <p className="admin-page-subtitle">
          Gerencie as configurações do tenant e do agente vinculado.
        </p>
      </div>

      <TenantSettingsForm tenant={data.tenant} />

      <AgentConfigForm
        tenantId={data.tenant.id}
        initialAgent={data.agent}
        models={data.models}
        tools={data.tools}
      />

      <TenantKnowledgeManager
        tenantId={data.tenant.id}
        initialDocuments={data.knowledgeDocuments}
      />

      <TenantCalendarManager
        tenantId={data.tenant.id}
        initialCalendar={data.calendar}
        initialSchedule={data.scheduleConfig}
      />

      <TenantLeadsCard tenantId={data.tenant.id} leads={data.leads} />

      <TenantChannelsManager
        tenantId={data.tenant.id}
        tenantSlug={data.tenant.slug}
        initialChannels={data.channels}
      />

      <TenantWhatsAppManager
        tenantId={data.tenant.id}
        tenantSlug={data.tenant.slug}
        initialConfig={data.whatsappConfig}
      />

      <TenantMercadoLivreManager
        tenantId={data.tenant.id}
        initialIntegration={data.mercadoLivre}
      />

      <TenantEmbedSnippet tenantSlug={data.tenant.slug} />
    </div>
  );
}
