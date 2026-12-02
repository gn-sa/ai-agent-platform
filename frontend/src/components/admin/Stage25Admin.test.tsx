import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminTenant, AdminTenantMercadoLivre } from "@/types/admin";
import { TenantMercadoLivreManager } from "./TenantMercadoLivreManager";
import { TenantSettingsForm } from "./TenantSettingsForm";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: vi.fn()
  })
}));

function jsonResponse(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

const sampleTenant: AdminTenant = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Loja Teste",
  slug: "loja-teste",
  status: "active",
  allowedOrigins: ["https://loja.com.br"],
  createdAt: "2026-12-01T10:00:00.000Z"
};

describe("Stage 25 Admin UI — Allowed Origins & Mercado Livre", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    pushMock.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("should edit and save allowedOrigins on TenantSettingsForm", async () => {
    const updatedTenant: AdminTenant = {
      ...sampleTenant,
      allowedOrigins: ["https://loja.com.br", "https://app.loja.com.br"]
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: updatedTenant }));

    render(<TenantSettingsForm tenant={sampleTenant} />);

    const textarea = screen.getByLabelText("Domínios Autorizados (Widget)");
    fireEvent.change(textarea, {
      target: { value: "https://loja.com.br\nhttps://app.loja.com.br/" }
    });

    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${sampleTenant.id}`,
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            allowedOrigins: ["https://loja.com.br", "https://app.loja.com.br"]
          })
        })
      );
      expect(screen.getByRole("status")).toHaveTextContent(
        "Dados do tenant atualizados com sucesso."
      );
    });
  });

  it("should render Mercado Livre card, toggle preferences, and disconnect", async () => {
    const connectedMeli: AdminTenantMercadoLivre = {
      tenantId: sampleTenant.id,
      status: "connected",
      sellerId: "998877",
      sellerNickname: "LOJA_OFICIAL",
      autoReplyQuestions: true,
      autoReplyMessages: true,
      oauthConfigured: true,
      updatedAt: "2026-12-02T12:00:00.000Z"
    };

    const updatedPrefs: AdminTenantMercadoLivre = {
      ...connectedMeli,
      autoReplyQuestions: false
    };

    const disconnected: AdminTenantMercadoLivre = {
      ...updatedPrefs,
      status: "disconnected",
      sellerId: null,
      sellerNickname: null
    };

    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { data: updatedPrefs }))
      .mockResolvedValueOnce(jsonResponse(200, { data: disconnected }));

    render(
      <TenantMercadoLivreManager
        tenantId={sampleTenant.id}
        initialIntegration={connectedMeli}
      />
    );

    expect(screen.getByText("LOJA_OFICIAL")).toBeInTheDocument();
    expect(screen.getByText("Conectado")).toBeInTheDocument();

    fireEvent.click(
      screen.getByLabelText(/Responder perguntas pré-venda automaticamente/i)
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${sampleTenant.id}/mercadolivre`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            autoReplyQuestions: false,
            autoReplyMessages: true
          })
        })
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Desconectar" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${sampleTenant.id}/mercadolivre`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ status: "disconnected" })
        })
      );
      expect(screen.getByText("Desconectado")).toBeInTheDocument();
    });
  });
});
