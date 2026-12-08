"use client";

import { useEffect, useRef } from "react";
import type { ChatMessage } from "@/types/chat";

interface ChatMessageListProps {
  messages: ChatMessage[];
  isLoadingHistory: boolean;
  isSending: boolean;
}

function splitAssistantBubbles(content: string): string[] {
  const blocks = content
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
  return blocks.length > 0 ? blocks : [content];
}

export function ChatMessageList({
  messages,
  isLoadingHistory,
  isSending
}: ChatMessageListProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, isSending]);

  if (isLoadingHistory) {
    return (
      <div className="chat-messages chat-messages-center" aria-live="polite">
        <p className="chat-status-text">Carregando histórico da conversa...</p>
      </div>
    );
  }

  const safeMessages = messages.filter((m): m is ChatMessage => Boolean(m));

  if (safeMessages.length === 0 && !isSending) {
    return (
      <div className="chat-messages chat-messages-center">
        <div className="chat-empty-state">
          <p className="chat-empty-title">Como posso ajudar hoje?</p>
          <p className="chat-empty-subtitle">
            Envie uma mensagem abaixo para iniciar o atendimento.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="chat-messages" role="log" aria-live="polite">
      {safeMessages.map((message) => {
        const isUser = message.role === "user";
        if (isUser) {
          return (
            <div
              key={message.id}
              className="chat-message-row chat-message-row-user"
            >
              <div className="chat-bubble chat-bubble-user">
                <p className="chat-bubble-text">{message.content}</p>
              </div>
            </div>
          );
        }

        const bubbles = splitAssistantBubbles(message.content);
        return bubbles.map((bubbleText, index) => (
          <div
            key={`${message.id}-bubble-${index}`}
            className="chat-message-row chat-message-row-assistant"
          >
            <div className="chat-bubble chat-bubble-assistant">
              <p className="chat-bubble-text">{bubbleText}</p>
            </div>
          </div>
        ));
      })}

      {isSending && (
        <div className="chat-message-row chat-message-row-assistant">
          <div className="chat-bubble chat-bubble-assistant chat-bubble-loading">
            <span className="chat-status-text">Assistente está digitando...</span>
          </div>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}
