import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminKnowledgeDocument } from "@/types/admin";
import { TenantKnowledgeManager } from "./TenantKnowledgeManager";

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

const tenantId = "11111111-1111-4111-8111-111111111111";

const initialDoc: AdminKnowledgeDocument = {
  id: "doc-1",
  tenantId,
  title: "Horário de Funcionamento",
  content: "Atendemos de segunda a sexta, das 9h às 18h.",
  status: "active",
  chunkCount: 1,
  createdAt: "2026-12-02T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z"
};

describe("TenantKnowledgeManager", () => {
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

  it("should add a knowledge document and remove it after confirmation", async () => {
    const newDoc: AdminKnowledgeDocument = {
      id: "doc-2",
      tenantId,
      title: "Política de Reembolso",
      content: "Reembolso integral em até 7 dias corridos após a compra.",
      status: "active",
      chunkCount: 1,
      createdAt: "2026-12-02T11:00:00.000Z",
      updatedAt: "2026-12-02T11:00:00.000Z"
    };

    fetchMock
      .mockResolvedValueOnce(jsonResponse(201, { data: newDoc }))
      .mockResolvedValueOnce(jsonResponse(200, { data: { deleted: true, id: "doc-1" } }));

    render(
      <TenantKnowledgeManager tenantId={tenantId} initialDocuments={[initialDoc]} />
    );

    expect(screen.getByText("Base de Conhecimento (1)")).toBeInTheDocument();
    expect(screen.getByText("Horário de Funcionamento")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Título do documento"), {
      target: { value: "Política de Reembolso" }
    });
    fireEvent.change(screen.getByLabelText("Conteúdo"), {
      target: {
        value: "Reembolso integral em até 7 dias corridos após a compra."
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar documento" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${tenantId}/knowledge`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            title: "Política de Reembolso",
            content: "Reembolso integral em até 7 dias corridos após a compra."
          })
        })
      );
      expect(screen.getByText("Base de Conhecimento (2)")).toBeInTheDocument();
      expect(screen.getByText("Política de Reembolso")).toBeInTheDocument();
    });

    // Remover o primeiro documento (que está em segundo na lista após inserção no topo)
    const removeButtons = screen.getAllByRole("button", { name: "Remover" });
    fireEvent.click(removeButtons[1]);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${tenantId}/knowledge/doc-1`,
        expect.objectContaining({ method: "DELETE" })
      );
      expect(screen.getByText("Base de Conhecimento (1)")).toBeInTheDocument();
      expect(screen.queryByText("Horário de Funcionamento")).not.toBeInTheDocument();
    });
  });
});
