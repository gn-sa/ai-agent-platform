import { ConversationsMonitor } from "@/components/admin/ConversationsMonitor";
import {
  fetchAdminConversationsPageData,
  requireAdminServerSession
} from "@/lib/admin-backend";

export const dynamic = "force-dynamic";

interface AdminConversationsPageProps {
  searchParams: Promise<{ tenantId?: string }>;
}

export default async function AdminConversationsPage({
  searchParams
}: AdminConversationsPageProps) {
  await requireAdminServerSession();
  const { tenantId } = await searchParams;
  const data = await fetchAdminConversationsPageData(tenantId);

  return (
    <ConversationsMonitor
      tenants={data.tenants}
      initialTenantId={data.selectedTenantId}
      initialConversations={data.conversations}
      initialError={data.backendError}
    />
  );
}
