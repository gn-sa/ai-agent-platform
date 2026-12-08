import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminChannelConnection } from "@/types/admin";
import { TenantChannelsManager } from "./TenantChannelsManager";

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

describe("TenantChannelsManager", () => {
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

  it("should render webhook URLs for Instagram and Telegram (excluding WhatsApp) and save channel configuration", async () => {
    const savedTelegram: AdminChannelConnection = {
      id: "ch-tg-1",
      tenantId,
      channel: "telegram",
      provider: "telegram",
      status: "active",
      verifyToken: "tg-secret-1",
      hasAccessToken: true,
      externalAccountId: null,
      apiBaseUrl: null,
      createdAt: "2026-12-02T12:00:00.000Z",
      updatedAt: "2026-12-02T12:00:00.000Z"
    };

    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: savedTelegram }));

    render(
      <TenantChannelsManager
        tenantId={tenantId}
        tenantSlug="clinica-sorriso"
        initialChannels={[]}
      />
    );

    expect(
      screen.queryByText("http://localhost:3000/api/webhooks/whatsapp/clinica-sorriso")
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("http://localhost:3000/api/webhooks/instagram/clinica-sorriso")
    ).toBeInTheDocument();
    expect(
      screen.getByText("http://localhost:3000/api/webhooks/telegram/clinica-sorriso")
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Bot Token"), {
      target: { value: "123456:telegram-bot-token" }
    });
    fireEvent.change(screen.getByLabelText("Secret Token (opcional)"), {
      target: { value: "tg-secret-1" }
    });

    const statusSelects = screen.getAllByLabelText("Status");
    fireEvent.change(statusSelects[1], { target: { value: "active" } });

    fireEvent.click(screen.getByRole("button", { name: "Salvar Telegram" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/tenants/${tenantId}/channels/telegram`,
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            provider: "telegram",
            status: "active",
            verifyToken: "tg-secret-1",
            accessToken: "123456:telegram-bot-token",
            externalAccountId: null,
            apiBaseUrl: null
          })
        })
      );
      expect(screen.getByRole("status")).toHaveTextContent(
        "Configuração de Telegram salva com sucesso."
      );
      expect(screen.getByText("Token configurado")).toBeInTheDocument();
    });
  });
});
