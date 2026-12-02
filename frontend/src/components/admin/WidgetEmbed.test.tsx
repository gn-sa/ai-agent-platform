import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TenantEmbedSnippet } from "./TenantEmbedSnippet";

const WIDGET_SCRIPT_PATH = path.resolve(process.cwd(), "public/widget.js");
const widgetScriptSource = fs.readFileSync(WIDGET_SCRIPT_PATH, "utf8");

describe("Embeddable Widget & Snippet Generator", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    document.head.innerHTML = "";
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    document.head.innerHTML = "";
  });

  it("should mount floating button and iframe with /chat/<slug>?embed=1, toggle panel, and sanitize data-color", () => {
    const script = document.createElement("script");
    script.src = "https://widget.example.com/widget.js";
    script.setAttribute("data-tenant", "clinica-sorriso");
    script.setAttribute("data-label", "Ajuda Online");
    script.setAttribute("data-color", "javascript:alert(1)");
    document.head.appendChild(script);

    // Executar IIFE do widget.js
    new Function(widgetScriptSource)();

    const button = document.getElementById("ai-agent-widget-toggle") as HTMLButtonElement;
    const panel = document.getElementById("ai-agent-widget-panel") as HTMLDivElement;
    const iframe = panel.querySelector("iframe") as HTMLIFrameElement;

    expect(button).not.toBeNull();
    expect(button.textContent).toBe("Ajuda Online");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    // Cor inválida deve cair no fallback #111827 -> rgb(17, 24, 39)
    expect(button.style.backgroundColor).toBe("rgb(17, 24, 39)");

    expect(panel.style.display).toBe("none");
    expect(iframe.src).toBe("https://widget.example.com/chat/clinica-sorriso?embed=1");

    // Abrir
    fireEvent.click(button);
    expect(panel.style.display).toBe("block");
    expect(button.getAttribute("aria-expanded")).toBe("true");

    // Fechar por postMessage de outra origem deve ser ignorado
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://evil.example.com",
        data: { type: "ai-agent-widget:close" }
      })
    );
    expect(panel.style.display).toBe("block");

    // Fechar por postMessage da origem correta
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://widget.example.com",
        data: { type: "ai-agent-widget:close" }
      })
    );
    expect(panel.style.display).toBe("none");
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("should reject invalid data-tenant and not mount widget", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const script = document.createElement("script");
    script.src = "https://widget.example.com/widget.js";
    script.setAttribute("data-tenant", "../evil<script>");
    document.head.appendChild(script);

    new Function(widgetScriptSource)();

    expect(document.getElementById("ai-agent-widget-root")).toBeNull();
    expect(warnSpy).toHaveBeenCalled();
  });

  it("should render embed snippet with tenant slug and copy to clipboard on click", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true
    });

    render(<TenantEmbedSnippet tenantSlug="clinica-sorriso" />);

    const expectedSnippet = `<script src="${window.location.origin}/widget.js" data-tenant="clinica-sorriso" async></script>`;
    expect(screen.getByText(expectedSnippet)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copiar código" }));

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(expectedSnippet);
      expect(screen.getByRole("button", { name: "Copiado!" })).toBeInTheDocument();
    });
  });
});
