"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ChatApiError,
  fetchChatHistory,
  sendChatMessage
} from "@/services/chat-api";
import {
  clearChatSession,
  loadChatSession,
  saveChatSession
} from "@/services/session-storage";
import type { ChatMessage, StoredChatSession } from "@/types/chat";

export interface UseChatResult {
  messages: ChatMessage[];
  isLoadingHistory: boolean;
  isSending: boolean;
  aiPaused: boolean;
  error: string | null;
  canRetry: boolean;
  sessionExpired: boolean;
  hasActiveConversation: boolean;
  sendMessage: (content: string) => Promise<boolean>;
  retryLastMessage: () => Promise<boolean>;
  startNewConversation: () => void;
  clearError: () => void;
}

const SILENT_RETRY_DELAY_MS = 1500;

function isTransientChatError(err: unknown): boolean {
  return (
    err instanceof ChatApiError &&
    (err.status === 0 ||
      err.status === 502 ||
      err.status === 503 ||
      err.status === 504)
  );
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function useChat(tenantSlug: string): UseChatResult {
  const [session, setSession] = useState<StoredChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [aiPaused, setAiPaused] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [retryableMessage, setRetryableMessage] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setMessages([]);
    setAiPaused(false);
    setError(null);
    setRetryableMessage(null);
    setSessionExpired(false);

    const stored = loadChatSession(tenantSlug);
    setSession(stored);

    if (!stored) {
      setIsLoadingHistory(false);
      return;
    }

    setIsLoadingHistory(true);
    fetchChatHistory({
      tenantSlug,
      conversationId: stored.conversationId,
      sessionToken: stored.sessionToken
    })
      .then((data) => {
        if (!cancelled) {
          setMessages(data.messages);
        }
      })
      .catch((err) => {
        if (cancelled) {
          return;
        }

        if (err instanceof ChatApiError && err.status === 401) {
          clearChatSession(tenantSlug);
          setSession(null);
          setSessionExpired(true);
          setError(err.message);
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível carregar o histórico da conversa."
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingHistory(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [tenantSlug]);

  const sendMessage = useCallback(
    async (rawContent: string): Promise<boolean> => {
      const trimmed = rawContent.trim();
      if (!trimmed || isSending) {
        return false;
      }

      setError(null);
      setRetryableMessage(null);
      setSessionExpired(false);

      const optimisticId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const optimisticUserMessage: ChatMessage = {
        id: optimisticId,
        role: "user",
        content: trimmed,
        createdAt: new Date().toISOString()
      };

      setMessages((prev) => [...prev, optimisticUserMessage]);
      setIsSending(true);

      const requestParams = {
        tenantSlug,
        message: trimmed,
        ...(session
          ? {
              conversationId: session.conversationId,
              sessionToken: session.sessionToken
            }
          : {})
      };

      const applySuccess = (result: Awaited<ReturnType<typeof sendChatMessage>>) => {
        if (!session && result.sessionToken) {
          const newSession: StoredChatSession = {
            tenantSlug,
            conversationId: result.conversationId,
            sessionToken: result.sessionToken
          };
          saveChatSession(newSession);
          setSession(newSession);
        }

        const assistantMessage = result.message;
        if (assistantMessage !== null && assistantMessage !== undefined) {
          setMessages((prev) => [...prev, assistantMessage]);
        }
        setAiPaused(Boolean(result.aiPaused) || assistantMessage == null);
      };

      try {
        const result = await sendChatMessage(requestParams);
        applySuccess(result);
        return true;
      } catch (err) {
        if (isTransientChatError(err)) {
          await waitMs(SILENT_RETRY_DELAY_MS);
          try {
            const retryResult = await sendChatMessage(requestParams);
            applySuccess(retryResult);
            return true;
          } catch (retryErr) {
            setMessages((prev) => prev.filter((msg) => msg.id !== optimisticId));

            if (isTransientChatError(retryErr)) {
              setRetryableMessage(trimmed);
              return false;
            }

            if (retryErr instanceof ChatApiError && retryErr.status === 401) {
              clearChatSession(tenantSlug);
              setSession(null);
              setSessionExpired(true);
            }

            setError(
              retryErr instanceof Error
                ? retryErr.message
                : "Não foi possível enviar sua mensagem."
            );
            return false;
          }
        }

        setMessages((prev) => prev.filter((msg) => msg.id !== optimisticId));

        if (err instanceof ChatApiError && err.status === 401) {
          clearChatSession(tenantSlug);
          setSession(null);
          setSessionExpired(true);
        }

        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível enviar sua mensagem."
        );
        return false;
      } finally {
        setIsSending(false);
      }
    },
    [isSending, session, tenantSlug]
  );

  const retryLastMessage = useCallback(async (): Promise<boolean> => {
    if (!retryableMessage) {
      return false;
    }
    return sendMessage(retryableMessage);
  }, [retryableMessage, sendMessage]);

  const startNewConversation = useCallback(() => {
    clearChatSession(tenantSlug);
    setSession(null);
    setMessages([]);
    setAiPaused(false);
    setError(null);
    setRetryableMessage(null);
    setSessionExpired(false);
  }, [tenantSlug]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    messages,
    isLoadingHistory,
    isSending,
    aiPaused,
    error,
    canRetry: retryableMessage !== null,
    sessionExpired,
    hasActiveConversation: session !== null,
    sendMessage,
    retryLastMessage,
    startNewConversation,
    clearError
  };
}
