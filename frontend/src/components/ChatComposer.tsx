"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

interface ChatComposerProps {
  disabled: boolean;
  prefillMessage?: string | undefined;
  onSend: (message: string) => Promise<boolean>;
}

export function ChatComposer({ disabled, prefillMessage, onSend }: ChatComposerProps) {
  const [text, setText] = useState(() => prefillMessage ?? "");
  const lastAppliedPrefillRef = useRef<string | undefined>(prefillMessage);

  useEffect(() => {
    if (!prefillMessage || prefillMessage === lastAppliedPrefillRef.current) {
      return;
    }
    lastAppliedPrefillRef.current = prefillMessage;
    setText(prefillMessage);
  }, [prefillMessage]);

  async function submitMessage() {
    const trimmed = text.trim();
    if (!trimmed || disabled) {
      return;
    }

    const previous = text;
    setText("");
    const sent = await onSend(trimmed);
    if (!sent) {
      setText(previous);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitMessage();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitMessage();
    }
  }

  return (
    <form className="chat-composer" onSubmit={handleSubmit}>
      <textarea
        className="chat-input"
        aria-label="Mensagem"
        placeholder="Digite sua mensagem..."
        rows={1}
        maxLength={4000}
        value={text}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <button
        type="submit"
        className="chat-send-button"
        disabled={disabled || text.trim().length === 0}
      >
        {disabled ? "Enviando..." : "Enviar"}
      </button>
    </form>
  );
}
