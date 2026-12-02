"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { logoutAdmin } from "@/services/admin-api";

export function AdminHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await logoutAdmin();
    } finally {
      router.push("/admin/login");
      router.refresh();
      setIsLoggingOut(false);
    }
  }

  const isOverviewActive = pathname === "/admin";
  const isTenantsActive =
    pathname === "/admin/tenants" || pathname.startsWith("/admin/tenants/");

  return (
    <header className="admin-header">
      <div className="admin-header-inner">
        <div className="admin-brand">
          <span className="admin-brand-title">AI Agent Platform</span>
          <span className="admin-badge">Admin</span>
        </div>

        <nav className="admin-nav" aria-label="Navegação administrativa">
          <Link
            href="/admin"
            className={`admin-nav-link ${isOverviewActive ? "admin-nav-link-active" : ""}`}
            aria-current={isOverviewActive ? "page" : undefined}
          >
            Visão Geral
          </Link>
          <Link
            href="/admin/tenants"
            className={`admin-nav-link ${isTenantsActive ? "admin-nav-link-active" : ""}`}
            aria-current={isTenantsActive ? "page" : undefined}
          >
            Tenants
          </Link>
          <span
            className="admin-nav-link admin-nav-link-disabled"
            aria-disabled="true"
            title="Disponível na próxima etapa"
          >
            Conversas <span className="admin-nav-tag">Em breve</span>
          </span>
        </nav>

        <button
          type="button"
          className="admin-button admin-button-secondary"
          onClick={handleLogout}
          disabled={isLoggingOut}
        >
          {isLoggingOut ? "Saindo..." : "Sair"}
        </button>
      </div>
    </header>
  );
}
