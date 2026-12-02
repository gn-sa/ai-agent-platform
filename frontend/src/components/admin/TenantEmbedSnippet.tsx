"use client";

import { useEffect, useState } from "react";

interface TenantEmbedSnippetProps {
  tenantSlug: string;
}

const DEFAULT_PUBLIC_ORIGIN = "http://localhost:3001";

export function TenantEmbedSnippet({ tenantSlug }: TenantEmbedSnippetProps) {
  const [origin, setOrigin] = useState(DEFAULT_PUBLIC_ORIGIN);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  const snippet = `<script src="${origin}/widget.js" data-tenant="${tenantSlug}" async></script>`;

  async function handleCopy() {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(snippet);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = snippet;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "absolute";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="embed-snippet-title">
      <div className="admin-card-header">
        <div>
          <h2 id="embed-snippet-title" className="admin-card-title">
            Incorporar Widget no Site
          </h2>
          <p className="admin-card-subtitle">
            Cole este script antes de fechar a tag &lt;/body&gt; do site do cliente.
          </p>
        </div>
        <button
          type="button"
          className="admin-button admin-button-secondary"
          onClick={() => void handleCopy()}
        >
          {copied ? "Copiado!" : "Copiar código"}
        </button>
      </div>

      <pre className="admin-snippet-code">
        <code>{snippet}</code>
      </pre>

      <p className="admin-field-hint">
        Importante: o tenant e o agente vinculado precisam estar com status{" "}
        <strong>Ativo</strong> para responder no site. Você pode personalizar{" "}
        <code>data-label</code> e <code>data-color=&quot;#111827&quot;</code> opcionalmente.
      </p>
    </section>
  );
}
