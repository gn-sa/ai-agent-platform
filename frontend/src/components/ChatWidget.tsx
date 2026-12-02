"use client";

import { ChatComposer } from "@/components/ChatComposer";
import { ChatMessageList } from "@/components/ChatMessageList";
import { useChat } from "@/hooks/useChat";

interface ChatWidgetProps {
  tenantSlug: string;
  isEmbedded?: boolean;
}

export function ChatWidget({ tenantSlug, isEmbedded = false }: ChatWidgetProps) {
  const {
    messages,
    isLoadingHistory,
    isSending,
    aiPaused,
    error,
    sessionExpired,
    hasActiveConversation,
    sendMessage,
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
        />

        {aiPaused ? (
          <div className="chat-handoff-notice" role="status">
            Seu atendimento já foi encaminhado para nossa equipe e continuará por aqui mesmo.
          </div>
        ) : null}

        <ChatComposer
          disabled={isSending || isLoadingHistory}
          onSend={sendMessage}
        />
      </section>
    </main>
  );
}
