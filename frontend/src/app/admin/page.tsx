import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminOverview } from "@/components/admin/AdminOverview";
import { ADMIN_SESSION_COOKIE_NAME, verifyAdminSessionToken } from "@/lib/admin-auth";
import { fetchAdminOverviewData } from "@/lib/admin-backend";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;

  if (!verifyAdminSessionToken(token)) {
    redirect("/admin/login");
  }

  const data = await fetchAdminOverviewData();

  return (
    <AdminOverview
      tenants={data.tenants}
      models={data.models}
      backendError={data.backendError}
    />
  );
}
