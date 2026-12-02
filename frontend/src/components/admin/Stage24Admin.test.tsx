import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AdminConversation,
  AdminConversationMessage,
  AdminModelCatalogItem,
  AdminTenant,
  AdminToolCatalogItem
} from "@/types/admin";
import { AgentConfigForm } from "./AgentConfigForm";
import { ConversationsMonitor } from "./ConversationsMonitor";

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

const sampleModels: AdminModelCatalogItem[] = [
  { id: "gemini-2.5-flash", provider: "gemini", available: true }
];

const sampleTools: AdminToolCatalogItem[] = [
  {
    name: "request_human_handoff",
    description: "Transfere para humano",
    parametersSchema: { type: "object" }
  },
  {
    name: "save_lead_summary",
    description: "Salva lead",
    parametersSchema: { type: "object" }
  },
  {
    name: "check_availability",
    description: "Consulta agenda",
    parametersSchema: { type: "object" }
  },
  {
    name: "schedule_meet_meeting",
    description: "Agenda Meet",
    parametersSchema: { type: "object" }
  }
];

describe("Stage 24 Admin UI — Templates & Human Handoff", () => {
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

  it("should fill instructions and allowedTools checkboxes when selecting any of the 4 agent templates", () => {
    render(
      <AgentConfigForm
        tenantId="tenant-1"
        initialAgent={null}
        models={sampleModels}
        tools={sampleTools}
      />
    );

    const templateSelect = screen.getByLabelText("Modelo de Agente (Template)");
    const instructionsTextarea = screen.getByLabelText(
      "Instruções"
    ) as HTMLTextAreaElement;

    const handoffCheckbox = screen.getByLabelText(/request_human_handoff/i) as HTMLInputElement;
    const leadCheckbox = screen.getByLabelText(/save_lead_summary/i) as HTMLInputElement;
    const checkAvailCheckbox = screen.getByLabelText(/check_availability/i) as HTMLInputElement;
    const scheduleCheckbox = screen.getByLabelText(/schedule_meet_meeting/i) as HTMLInputElement;

    // 1. Agendamento (Google Meet)
    fireEvent.change(templateSelect, { target: { value: "scheduling_meet" } });
    expect(instructionsTextarea.value).toContain("check_availability");
    expect(checkAvailCheckbox.checked).toBe(true);
    expect(scheduleCheckbox.checked).toBe(true);
    expect(handoffCheckbox.checked).toBe(true);
    expect(leadCheckbox.checked).toBe(false);

    // 2. Qualificação de Lead
    fireEvent.change(templateSelect, { target: { value: "lead_qualification" } });
    expect(instructionsTextarea.value).toContain("save_lead_summary");
    expect(leadCheckbox.checked).toBe(true);
    expect(handoffCheckbox.checked).toBe(true);
    expect(checkAvailCheckbox.checked).toBe(false);

    // 3. Catálogo / Vendas
    fireEvent.change(templateSelect, { target: { value: "catalog_sales" } });
    expect(instructionsTextarea.value).toContain("catálogo");
    expect(instructionsTextarea.value).toContain("confirmar a entrega e enviar o pagamento");
    expect(handoffCheckbox.checked).toBe(true);
    expect(leadCheckbox.checked).toBe(false);

    // 4. Atendimento + FAQ
    fireEvent.change(templateSelect, { target: { value: "support_faq" } });
    expect(instructionsTextarea.value).toContain("Base de Conhecimento");
    expect(instructionsTextarea.value).toContain("especialista da equipe dar sequência");
    expect(handoffCheckbox.checked).toBe(true);
  });

  it("should display 'Aguardando Humano' badge, handoff reason/summary, and call resume-ai on 'Retomar IA'", async () => {
    const tenants: AdminTenant[] = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Acme",
        slug: "acme",
        status: "active",
        createdAt: "2026-12-01T10:00:00.000Z"
      }
    ];

    const pausedConversation: AdminConversation = {
      id: "aaaa1111-1111-4111-8111-111111111111",
      tenantId: tenants[0].id,
      agentId: "agent-1",
      channel: "whatsapp",
      status: "open",
      aiPaused: true,
      handoffRequestedAt: "2026-12-02T10:05:00.000Z",
      handoffReason: "Cliente pediu desconto especial",
      handoffSummary: "Quer fechar 10 licenças anuais.",
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-02T10:05:00.000Z"
    };

    const messages: AdminConversationMessage[] = [
      {
        id: "msg-1",
        conversationId: pausedConversation.id,
        tenantId: tenants[0].id,
        role: "user",
        content: "Preciso falar com um vendedor",
        createdAt: "2026-12-02T10:04:00.000Z"
      }
    ];

    const resumedConversation: AdminConversation = {
      ...pausedConversation,
      aiPaused: false
    };

    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { data: messages }))
      .mockResolvedValueOnce(jsonResponse(200, { data: resumedConversation }));

    render(
      <ConversationsMonitor
        tenants={tenants}
        initialTenantId={tenants[0].id}
        initialConversations={[pausedConversation]}
        initialError={null}
      />
    );

    expect(screen.getByText("Aguardando Humano")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /#aaaa1111/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Motivo: Cliente pediu desconto especial")
      ).toBeInTheDocument();
      expect(
        screen.getByText("Resumo: Quer fechar 10 licenças anuais.")
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Retomar IA" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/conversations/${pausedConversation.id}/resume-ai`,
        expect.objectContaining({ method: "POST" })
      );
      expect(screen.getByRole("status")).toHaveTextContent("IA retomada com sucesso.");
      expect(screen.queryByText("Aguardando Humano")).not.toBeInTheDocument();
    });
  });
});
