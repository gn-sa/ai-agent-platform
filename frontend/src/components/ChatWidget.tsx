"use client";

import { ChatComposer } from "@/components/ChatComposer";
import { ChatMessageList } from "@/components/ChatMessageList";
import { useChat } from "@/hooks/useChat";

interface ChatWidgetProps {
  tenantSlug: string;
}

export function ChatWidget({ tenantSlug }: ChatWidgetProps) {
  const {
    messages,
    isLoadingHistory,
    isSending,
    error,
    sessionExpired,
    hasActiveConversation,
    sendMessage,
    startNewConversation
  } = useChat(tenantSlug);

  return (
    <main className="chat-page">
      <section className="chat-card" aria-label="Chat de atendimento">
        <header className="chat-header">
          <div>
            <h1 className="chat-title">Atendimento Virtual</h1>
            <p className="chat-subtitle">{tenantSlug}</p>
          </div>
          <button
            type="button"
            className="chat-new-button"
            onClick={startNewConversation}
            disabled={isSending || isLoadingHistory}
          >
            Nova conversa
          </button>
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

        <ChatComposer
          disabled={isSending || isLoadingHistory}
          onSend={sendMessage}
        />
      </section>
    </main>
  );
}
