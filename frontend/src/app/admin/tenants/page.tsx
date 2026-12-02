import { TenantsManager } from "@/components/admin/TenantsManager";
import { fetchAdminTenantsData, requireAdminServerSession } from "@/lib/admin-backend";

export const dynamic = "force-dynamic";

export default async function AdminTenantsPage() {
  await requireAdminServerSession();
  const data = await fetchAdminTenantsData();

  return (
    <TenantsManager
      initialTenants={data.tenants}
      initialError={data.backendError}
    />
  );
}
