import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AdminConversation,
  AdminConversationMessage,
  AdminTenant
} from "@/types/admin";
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

const tenants: AdminTenant[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Tenant Alpha",
    slug: "tenant-alpha",
    status: "active",
    createdAt: "2026-12-01T10:00:00.000Z"
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Tenant Beta",
    slug: "tenant-beta",
    status: "inactive",
    createdAt: "2026-12-01T11:00:00.000Z"
  }
];

const alphaConversations: AdminConversation[] = [
  {
    id: "aaaa1111-1111-4111-8111-111111111111",
    tenantId: tenants[0].id,
    agentId: "agent-a",
    channel: "web",
    status: "open",
    createdAt: "2026-12-02T10:00:00.000Z",
    updatedAt: "2026-12-02T10:05:00.000Z"
  },
  {
    id: "bbbb2222-2222-4222-8222-222222222222",
    tenantId: tenants[0].id,
    agentId: "agent-a",
    channel: "web",
    status: "closed",
    createdAt: "2026-12-02T09:00:00.000Z",
    updatedAt: "2026-12-02T09:15:00.000Z"
  }
];

const betaConversations: AdminConversation[] = [
  {
    id: "cccc3333-3333-4333-8333-333333333333",
    tenantId: tenants[1].id,
    agentId: "agent-b",
    channel: "whatsapp",
    status: "open",
    createdAt: "2026-12-02T11:00:00.000Z",
    updatedAt: "2026-12-02T11:00:00.000Z"
  }
];

const alphaMessages: AdminConversationMessage[] = [
  {
    id: "msg-1",
    conversationId: alphaConversations[0].id,
    tenantId: tenants[0].id,
    role: "user",
    content: "Qual o horário de funcionamento?",
    createdAt: "2026-12-02T10:00:00.000Z"
  },
  {
    id: "msg-2",
    conversationId: alphaConversations[0].id,
    tenantId: tenants[0].id,
    role: "tool",
    content: "get_current_time => 10:00",
    createdAt: "2026-12-02T10:00:01.000Z"
  },
  {
    id: "msg-3",
    conversationId: alphaConversations[0].id,
    tenantId: tenants[0].id,
    role: "assistant",
    content: "Atendemos das 8h às 18h.",
    createdAt: "2026-12-02T10:00:02.000Z"
  }
];

describe("ConversationsMonitor", () => {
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

  it("should render initial conversations and filter by status", () => {
    render(
      <ConversationsMonitor
        tenants={tenants}
        initialTenantId={tenants[0].id}
        initialConversations={alphaConversations}
        initialError={null}
      />
    );

    expect(screen.getByText("Conversas (2)")).toBeInTheDocument();
    expect(screen.getByText("#aaaa1111")).toBeInTheDocument();
    expect(screen.getByText("#bbbb2222")).toBeInTheDocument();

    const statusSelect = screen.getByLabelText("Status");
    fireEvent.change(statusSelect, { target: { value: "open" } });
    expect(screen.getByText("Conversas (1)")).toBeInTheDocument();
    expect(screen.getByText("#aaaa1111")).toBeInTheDocument();
    expect(screen.queryByText("#bbbb2222")).not.toBeInTheDocument();

    fireEvent.change(statusSelect, { target: { value: "closed" } });
    expect(screen.getByText("Conversas (1)")).toBeInTheDocument();
    expect(screen.getByText("#bbbb2222")).toBeInTheDocument();
    expect(screen.queryByText("#aaaa1111")).not.toBeInTheDocument();

    fireEvent.change(statusSelect, { target: { value: "all" } });
    expect(screen.getByText("Conversas (2)")).toBeInTheDocument();
  });

  it("should reload conversations when switching tenant", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: betaConversations }));

    render(
      <ConversationsMonitor
        tenants={tenants}
        initialTenantId={tenants[0].id}
        initialConversations={alphaConversations}
        initialError={null}
      />
    );

    fireEvent.change(screen.getByLabelText("Tenant"), {
      target: { value: tenants[1].id }
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${tenants[1].id}/conversations`,
        expect.objectContaining({ method: "GET" })
      );
      expect(screen.getByText("#cccc3333")).toBeInTheDocument();
      expect(screen.queryByText("#aaaa1111")).not.toBeInTheDocument();
    });
  });

  it("should load and display thread messages (user, assistant, tool) and close an open conversation", async () => {
    const closedConversation: AdminConversation = {
      ...alphaConversations[0],
      status: "closed",
      updatedAt: "2026-12-02T10:10:00.000Z"
    };

    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { data: alphaMessages }))
      .mockResolvedValueOnce(jsonResponse(200, { data: closedConversation }));

    render(
      <ConversationsMonitor
        tenants={tenants}
        initialTenantId={tenants[0].id}
        initialConversations={alphaConversations}
        initialError={null}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /#aaaa1111/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${tenants[0].id}/conversations/${alphaConversations[0].id}/messages`,
        expect.objectContaining({ method: "GET" })
      );
      expect(screen.getByText("Qual o horário de funcionamento?")).toBeInTheDocument();
      expect(screen.getByText("get_current_time => 10:00")).toBeInTheDocument();
      expect(screen.getByText("Atendemos das 8h às 18h.")).toBeInTheDocument();
      expect(screen.getByText("Visitante")).toBeInTheDocument();
      expect(screen.getByText("Ferramenta")).toBeInTheDocument();
      expect(screen.getByText("Assistente")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Encerrar conversa" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${tenants[0].id}/conversations/${alphaConversations[0].id}/close`,
        expect.objectContaining({ method: "POST" })
      );
      expect(screen.getByRole("status")).toHaveTextContent(
        "Conversa encerrada com sucesso."
      );
      expect(
        screen.queryByRole("button", { name: "Encerrar conversa" })
      ).not.toBeInTheDocument();
    });
  });
});
