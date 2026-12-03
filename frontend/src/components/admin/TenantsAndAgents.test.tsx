import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AdminAgent,
  AdminModelCatalogItem,
  AdminTenant,
  AdminToolCatalogItem
} from "@/types/admin";
import { AgentConfigForm } from "./AgentConfigForm";
import { TenantSettingsForm } from "./TenantSettingsForm";
import { TenantsManager } from "./TenantsManager";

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
  name: "Clínica Sorriso",
  slug: "clinica-sorriso",
  status: "active",
  createdAt: "2026-12-01T10:00:00.000Z"
};

const sampleModels: AdminModelCatalogItem[] = [
  { id: "gemini-2.5-flash", provider: "gemini", available: true },
  { id: "gemini-2.0-flash", provider: "gemini", available: false }
];

const sampleTools: AdminToolCatalogItem[] = [
  {
    name: "get_current_time",
    description: "Returns the current server time.",
    parametersSchema: { type: "object" }
  },
  {
    name: "lookup_faq",
    description: "Searches FAQ entries.",
    parametersSchema: { type: "object" }
  }
];

describe("Tenants and Agents Admin UI", () => {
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

  it("should list tenants, auto-normalize slug from name, create tenant, and display 409 duplicate slug error", async () => {
    const createdTenant: AdminTenant = {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Barbearia São Paulo",
      slug: "barbearia-sao-paulo",
      status: "active",
      createdAt: "2026-12-02T10:00:00.000Z"
    };

    fetchMock
      .mockResolvedValueOnce(jsonResponse(201, { data: createdTenant }))
      .mockResolvedValueOnce(
        jsonResponse(409, {
          error: { code: "CONFLICT", message: "Tenant slug already exists" }
        })
      );

    render(<TenantsManager initialTenants={[sampleTenant]} initialError={null} />);

    expect(screen.getByText("Clínica Sorriso")).toBeInTheDocument();

    const nameInput = screen.getByLabelText("Nome");
    const slugInput = screen.getByLabelText("Slug") as HTMLInputElement;

    fireEvent.change(nameInput, { target: { value: "Barbearia São Paulo" } });
    expect(slugInput.value).toBe("barbearia-sao-paulo");

    fireEvent.click(screen.getByRole("button", { name: "Criar Tenant" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/tenants",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            name: "Barbearia São Paulo",
            slug: "barbearia-sao-paulo",
            status: "active"
          })
        })
      );
      expect(screen.getByText("Tenants cadastrados (2)")).toBeInTheDocument();
      expect(screen.getByText("/barbearia-sao-paulo")).toBeInTheDocument();
    });

    // Tentativa de criar slug duplicado -> 409
    fireEvent.change(screen.getByLabelText("Nome"), {
      target: { value: "Barbearia São Paulo" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar Tenant" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Já existe um tenant cadastrado com este slug."
    );
  });

  it("should update tenant name and status without ever sending slug in PATCH", async () => {
    const updatedTenant: AdminTenant = {
      ...sampleTenant,
      name: "Clínica Sorriso VIP",
      status: "inactive"
    };

    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: updatedTenant }));

    render(<TenantSettingsForm tenant={sampleTenant} />);

    const slugField = screen.getByLabelText("Slug (somente leitura)") as HTMLInputElement;
    expect(slugField).toBeDisabled();
    expect(slugField.value).toBe("clinica-sorriso");

    fireEvent.change(screen.getByLabelText("Nome"), {
      target: { value: "Clínica Sorriso VIP" }
    });
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "inactive" }
    });

    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${sampleTenant.id}`,
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            name: "Clínica Sorriso VIP",
            status: "inactive"
          })
        })
      );
      expect(screen.getByRole("status")).toHaveTextContent(
        "Dados do tenant atualizados com sucesso."
      );
    });

    const sentBody = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect("slug" in sentBody).toBe(false);
  });

  it("should create an agent when tenant has none and switch to edit mode", async () => {
    const createdAgent: AdminAgent = {
      id: "33333333-3333-4333-8333-333333333333",
      tenantId: sampleTenant.id,
      name: "Bot Sorriso",
      instructions: "Atenda com cordialidade.",
      model: "gemini-2.5-flash",
      allowedTools: ["get_current_time"],
      status: "active",
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-02T10:00:00.000Z"
    };

    fetchMock.mockResolvedValueOnce(jsonResponse(201, { data: createdAgent }));

    render(
      <AgentConfigForm
        tenantId={sampleTenant.id}
        initialAgent={null}
        models={sampleModels}
        tools={sampleTools}
      />
    );

    expect(screen.getByText("Novo agente")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Nome do agente"), {
      target: { value: "Bot Sorriso" }
    });
    fireEvent.change(screen.getByLabelText("Instruções"), {
      target: { value: "Atenda com cordialidade." }
    });
    fireEvent.click(screen.getByLabelText(/get_current_time/i));

    fireEvent.click(screen.getByRole("button", { name: "Criar agente" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${sampleTenant.id}/agents`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            name: "Bot Sorriso",
            status: "active",
            model: "gemini-2.5-flash",
            instructions: "Atenda com cordialidade.",
            allowedTools: ["get_current_time"]
          })
        })
      );
      expect(screen.getByText("Modo edição")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Salvar agente" })).toBeInTheDocument();
    });
  });

  it("should edit an existing agent changing instructions, model, and allowedTools", async () => {
    const existingAgent: AdminAgent = {
      id: "33333333-3333-4333-8333-333333333333",
      tenantId: sampleTenant.id,
      name: "Bot Sorriso",
      instructions: "Instrução antiga.",
      model: "gemini-2.5-flash",
      allowedTools: ["get_current_time"],
      status: "active",
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-02T10:00:00.000Z"
    };

    const updatedAgent: AdminAgent = {
      ...existingAgent,
      instructions: "Nova instrução detalhada.",
      model: "gemini-2.0-flash",
      allowedTools: ["lookup_faq"]
    };

    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: updatedAgent }));

    render(
      <AgentConfigForm
        tenantId={sampleTenant.id}
        initialAgent={existingAgent}
        models={sampleModels}
        tools={sampleTools}
      />
    );

    expect(
      screen.getByText("gemini-2.5-flash (gemini — Disponível)")
    ).toBeInTheDocument();
    expect(
      screen.getByText("gemini-2.0-flash (gemini — Indisponível)")
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Modelo de IA"), {
      target: { value: "gemini-2.0-flash" }
    });
    fireEvent.change(screen.getByLabelText("Instruções"), {
      target: { value: "Nova instrução detalhada." }
    });
    fireEvent.click(screen.getByLabelText(/get_current_time/i));
    fireEvent.click(screen.getByLabelText(/lookup_faq/i));

    fireEvent.click(screen.getByRole("button", { name: "Salvar agente" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${sampleTenant.id}/agents/${existingAgent.id}`,
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            name: "Bot Sorriso",
            status: "active",
            model: "gemini-2.0-flash",
            instructions: "Nova instrução detalhada.",
            allowedTools: ["lookup_faq"]
          })
        })
      );
      expect(screen.getByRole("status")).toHaveTextContent(
        "Configuração do agente salva com sucesso."
      );
    });
  });
});
