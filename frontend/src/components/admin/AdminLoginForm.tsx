"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AdminApiError, loginAdmin } from "@/services/admin-api";

export function AdminLoginForm() {
  const router = useRouter();
  const [apiKey, setApiKey] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = apiKey.trim();

    if (trimmed.length === 0) {
      setErrorMessage("Informe a chave administrativa.");
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      await loginAdmin(trimmed);
      router.push("/admin");
      router.refresh();
    } catch (error) {
      if (error instanceof AdminApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Não foi possível autenticar. Tente novamente.");
      }
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="admin-login-page">
      <section className="admin-login-card" aria-labelledby="admin-login-title">
        <header className="admin-login-header">
          <span className="admin-badge">Painel Administrativo</span>
          <h1 id="admin-login-title" className="admin-login-title">
            AI Agent Platform
          </h1>
          <p className="admin-login-subtitle">
            Informe a chave administrativa para acessar a gestão da plataforma.
          </p>
        </header>

        <form className="admin-login-form" onSubmit={handleSubmit} noValidate>
          <div className="admin-field">
            <label htmlFor="admin-api-key" className="admin-label">
              Chave administrativa
            </label>
            <input
              id="admin-api-key"
              name="apiKey"
              type="password"
              autoComplete="current-password"
              className="admin-input"
              placeholder="Digite a chave de acesso"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              disabled={isLoading}
              required
            />
          </div>

          {errorMessage ? (
            <div className="admin-alert admin-alert-error" role="alert">
              {errorMessage}
            </div>
          ) : null}

          <button
            type="submit"
            className="admin-button admin-button-primary"
            disabled={isLoading}
          >
            {isLoading ? "Entrando..." : "Entrar"}
          </button>
        </form>
      </section>
    </main>
  );
}
