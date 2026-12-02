import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatWidget } from "./ChatWidget";

function jsonResponse(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("ChatWidget", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    window.sessionStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("should render empty state, header, composer and new conversation button", () => {
    render(<ChatWidget tenantSlug="mao-de-cera" />);

    expect(screen.getByText("Atendimento Virtual")).toBeInTheDocument();
    expect(screen.getByText("mao-de-cera")).toBeInTheDocument();
    expect(screen.getByText("Como posso ajudar hoje?")).toBeInTheDocument();
    expect(screen.getByLabelText("Mensagem")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Nova conversa" })).toBeInTheDocument();
  });

  it("should send first message, store session, continue conversation with x-visitor-session, and start a new conversation", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(200, {
          data: {
            conversationId: "conv-1",
            sessionToken: "token-secret-1",
            expiresAt: "2026-12-02T00:00:00.000Z",
            message: {
              id: "msg-a1",
              role: "assistant",
              content: "Olá! Em que posso ajudar?",
              createdAt: "2026-12-01T16:00:01.000Z"
            }
          }
        })
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          data: {
            conversationId: "conv-1",
            message: {
              id: "msg-a2",
              role: "assistant",
              content: "Nossos planos começam em R$ 99.",
              createdAt: "2026-12-01T16:00:03.000Z"
            }
          }
        })
      );

    render(<ChatWidget tenantSlug="mao-de-cera" />);

    const input = screen.getByLabelText("Mensagem");
    fireEvent.change(input, { target: { value: "Olá!" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => {
      expect(screen.getByText("Olá! Em que posso ajudar?")).toBeInTheDocument();
    });

    expect(screen.getByText("Olá!")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "http://localhost:3000/api/chat/mao-de-cera/messages",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ message: "Olá!" })
      })
    );

    const stored = JSON.parse(
      window.sessionStorage.getItem("ai_chat_session:mao-de-cera") ?? "{}"
    );
    expect(stored).toEqual({
      tenantSlug: "mao-de-cera",
      conversationId: "conv-1",
      sessionToken: "token-secret-1"
    });

    // Segunda mensagem envia conversationId e x-visitor-session
    fireEvent.change(input, { target: { value: "Quais são os preços?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => {
      expect(screen.getByText("Nossos planos começam em R$ 99.")).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "http://localhost:3000/api/chat/mao-de-cera/messages",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-visitor-session": "token-secret-1"
        },
        body: JSON.stringify({
          message: "Quais são os preços?",
          conversationId: "conv-1"
        })
      })
    );

    // Nova conversa limpa mensagens e sessionStorage
    fireEvent.click(screen.getByRole("button", { name: "Nova conversa" }));
    expect(screen.getByText("Como posso ajudar hoje?")).toBeInTheDocument();
    expect(window.sessionStorage.getItem("ai_chat_session:mao-de-cera")).toBeNull();
  });

  it("should recover history on mount when session exists and isolate sessions per tenant", async () => {
    window.sessionStorage.setItem(
      "ai_chat_session:tenant-a",
      JSON.stringify({
        tenantSlug: "tenant-a",
        conversationId: "conv-a",
        sessionToken: "token-a"
      })
    );
    window.sessionStorage.setItem(
      "ai_chat_session:tenant-b",
      JSON.stringify({
        tenantSlug: "tenant-b",
        conversationId: "conv-b",
        sessionToken: "token-b"
      })
    );

    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        data: {
          conversationId: "conv-a",
          messages: [
            {
              id: "m1",
              role: "user",
              content: "Oi A",
              createdAt: "2026-12-01T16:00:00.000Z"
            },
            {
              id: "m2",
              role: "assistant",
              content: "Olá do Tenant A",
              createdAt: "2026-12-01T16:00:01.000Z"
            }
          ]
        }
      })
    );

    const { rerender } = render(<ChatWidget tenantSlug="tenant-a" />);

    await waitFor(() => {
      expect(screen.getByText("Olá do Tenant A")).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3000/api/chat/tenant-a/conversations/conv-a/messages",
      {
        method: "GET",
        headers: {
          "x-visitor-session": "token-a"
        }
      }
    );

    // Trocar para tenant-b carrega apenas a sessão do tenant-b
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        data: {
          conversationId: "conv-b",
          messages: [
            {
              id: "m3",
              role: "assistant",
              content: "Olá do Tenant B",
              createdAt: "2026-12-01T16:00:02.000Z"
            }
          ]
        }
      })
    );

    rerender(<ChatWidget tenantSlug="tenant-b" />);

    await waitFor(() => {
      expect(screen.getByText("Olá do Tenant B")).toBeInTheDocument();
    });
    expect(screen.queryByText("Olá do Tenant A")).not.toBeInTheDocument();
  });

  it("should handle expired session (401), rate limit (429), and service unavailable (503)", async () => {
    window.sessionStorage.setItem(
      "ai_chat_session:acme",
      JSON.stringify({
        tenantSlug: "acme",
        conversationId: "conv-expired",
        sessionToken: "expired-token"
      })
    );

    fetchMock.mockResolvedValueOnce(
      jsonResponse(401, {
        error: { code: "UNAUTHORIZED", message: "Unauthorized" }
      })
    );

    render(<ChatWidget tenantSlug="acme" />);

    await waitFor(() => {
      expect(
        screen.getByText("Sua sessão expirou ou é inválida. Inicie uma nova conversa.")
      ).toBeInTheDocument();
    });

    expect(window.sessionStorage.getItem("ai_chat_session:acme")).toBeNull();

    // Erro 429 ao enviar mensagem
    fetchMock.mockResolvedValueOnce(
      jsonResponse(429, {
        error: { code: "RATE_LIMIT_EXCEEDED", message: "Too many requests" }
      })
    );

    const input = screen.getByLabelText("Mensagem");
    fireEvent.change(input, { target: { value: "Teste 429" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Muitas mensagens em pouco tempo. Aguarde alguns instantes e tente novamente."
        )
      ).toBeInTheDocument();
    });

    // Erro 503 ao enviar mensagem
    fetchMock.mockResolvedValueOnce(
      jsonResponse(503, {
        error: { code: "SERVICE_UNAVAILABLE", message: "AI service is temporarily unavailable" }
      })
    );

    fireEvent.change(input, { target: { value: "Teste 503" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "O assistente está temporariamente indisponível. Tente novamente em instantes."
        )
      ).toBeInTheDocument();
    });
  });

  it("should render close button when isEmbedded is true and postMessage to parent window", () => {
    const postMessageSpy = vi.fn();
    const originalParent = window.parent;
    Object.defineProperty(window, "parent", {
      value: { postMessage: postMessageSpy },
      configurable: true
    });

    try {
      render(<ChatWidget tenantSlug="mao-de-cera" isEmbedded />);

      const closeButton = screen.getByRole("button", { name: "Fechar chat" });
      expect(closeButton).toBeInTheDocument();

      fireEvent.click(closeButton);
      expect(postMessageSpy).toHaveBeenCalledWith(
        { type: "ai-agent-widget:close" },
        "*"
      );
    } finally {
      Object.defineProperty(window, "parent", {
        value: originalParent,
        configurable: true
      });
    }
  });

  it("should handle aiPaused=true with assistantMessage=null without crashing and show continuity notice", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        data: {
          conversationId: "conv-paused-1",
          sessionToken: "token-paused-1",
          expiresAt: "2026-12-03T00:00:00.000Z",
          aiPaused: true,
          message: null
        }
      })
    );

    render(<ChatWidget tenantSlug="mao-de-cera" />);

    const input = screen.getByLabelText("Mensagem");
    fireEvent.change(input, { target: { value: "Quero fechar meu pedido" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => {
      expect(screen.getByText("Quero fechar meu pedido")).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(
        "Seu atendimento já foi encaminhado para nossa equipe e continuará por aqui mesmo."
      );
    });
  });
});
