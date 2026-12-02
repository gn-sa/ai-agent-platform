import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { ADMIN_SESSION_COOKIE_NAME, verifyAdminSessionToken } from "@/lib/admin-auth";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  const isAuthenticated = verifyAdminSessionToken(token) !== null;

  if (!isAuthenticated) {
    return <>{children}</>;
  }

  return (
    <div className="admin-shell">
      <AdminHeader />
      <main className="admin-main">{children}</main>
    </div>
  );
}
