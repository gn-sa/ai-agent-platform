"use client";

import { useEffect, useState } from "react";
import { ChatComposer } from "@/components/ChatComposer";
import { ChatMessageList } from "@/components/ChatMessageList";
import { useChat } from "@/hooks/useChat";

interface ChatWidgetProps {
  tenantSlug: string;
  isEmbedded?: boolean;
  initialMessage?: string | undefined;
}

export function ChatWidget({
  tenantSlug,
  isEmbedded = false,
  initialMessage
}: ChatWidgetProps) {
  const [prefillMessage, setPrefillMessage] = useState<string | undefined>(
    initialMessage?.trim() || undefined
  );

  useEffect(() => {
    function handleWindowMessage(event: MessageEvent) {
      const data = event.data as { type?: unknown; message?: unknown } | null;
      if (
        data &&
        typeof data === "object" &&
        data.type === "DEMO_PREFILL_MESSAGE" &&
        typeof data.message === "string"
      ) {
        const trimmed = data.message.trim();
        if (trimmed) {
          setPrefillMessage(trimmed);
        }
      }
    }

    window.addEventListener("message", handleWindowMessage);
    return () => window.removeEventListener("message", handleWindowMessage);
  }, []);
  const {
    messages,
    isLoadingHistory,
    isSending,
    aiPaused,
    error,
    canRetry,
    sessionExpired,
    hasActiveConversation,
    sendMessage,
    retryLastMessage,
    startNewConversation
  } = useChat(tenantSlug);

  function handleCloseEmbed() {
    if (typeof window !== "undefined" && window.parent !== window) {
      window.parent.postMessage({ type: "ai-agent-widget:close" }, "*");
    }
  }

  return (
    <main className={isEmbedded ? "chat-page chat-page-embedded" : "chat-page"}>
      <section
        className={isEmbedded ? "chat-card chat-card-embedded" : "chat-card"}
        aria-label="Chat de atendimento"
      >
        <header className="chat-header">
          <div>
            <h1 className="chat-title">Atendimento Virtual</h1>
            <p className="chat-subtitle">{tenantSlug}</p>
          </div>
          <div className="chat-header-actions">
            <button
              type="button"
              className="chat-new-button"
              onClick={startNewConversation}
              disabled={isSending || isLoadingHistory}
            >
              Nova conversa
            </button>
            {isEmbedded ? (
              <button
                type="button"
                className="chat-close-button"
                onClick={handleCloseEmbed}
                aria-label="Fechar chat"
              >
                Fechar
              </button>
            ) : null}
          </div>
        </header>

        {error && (
          <div className="chat-error-banner" role="alert">
            <span>{error}</span>
            {sessionExpired && !hasActiveConversation && (
              <button
                type="button"
                className="chat-error-action"
                onClick={startNewConversation}
              >
                Iniciar nova conversa
              </button>
            )}
          </div>
        )}

        <ChatMessageList
          messages={messages}
          isLoadingHistory={isLoadingHistory}
          isSending={isSending}
          showRetryPrompt={canRetry}
          onRetry={() => {
            void retryLastMessage();
          }}
        />

        {aiPaused ? (
          <div className="chat-handoff-notice" role="status">
            Seu atendimento já foi encaminhado para nossa equipe e continuará por aqui mesmo.
          </div>
        ) : null}

        <ChatComposer
          disabled={isSending || isLoadingHistory}
          prefillMessage={prefillMessage}
          onSend={sendMessage}
        />
      </section>
    </main>
  );
}
