(function () {
  "use strict";

  var ROOT_ID = "ai-agent-widget-root";
  var SLUG_REGEX = /^[a-z0-9-]+$/;
  var HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
  var DEFAULT_LABEL = "Falar com atendimento";
  var DEFAULT_COLOR = "#111827";
  var MAX_LABEL_LENGTH = 40;

  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  if (document.getElementById(ROOT_ID)) {
    return;
  }

  var scriptEl =
    document.currentScript || document.querySelector("script[data-tenant]");

  if (!scriptEl || typeof scriptEl.getAttribute !== "function") {
    return;
  }

  var rawTenant = (scriptEl.getAttribute("data-tenant") || "").trim();
  if (!SLUG_REGEX.test(rawTenant)) {
    if (typeof console !== "undefined" && typeof console.warn === "function") {
      console.warn("[ai-agent-widget] Invalid or missing data-tenant attribute.");
    }
    return;
  }

  var rawLabel = (scriptEl.getAttribute("data-label") || "").trim();
  var label = rawLabel ? rawLabel.slice(0, MAX_LABEL_LENGTH) : DEFAULT_LABEL;

  var rawColor = (scriptEl.getAttribute("data-color") || "").trim();
  var accentColor = HEX_COLOR_REGEX.test(rawColor) ? rawColor : DEFAULT_COLOR;

  var baseOrigin = window.location.origin;
  try {
    if (scriptEl.src) {
      baseOrigin = new URL(scriptEl.src, window.location.href).origin;
    }
  } catch (_err) {
    baseOrigin = window.location.origin;
  }

  var iframeSrc =
    baseOrigin + "/chat/" + encodeURIComponent(rawTenant) + "?embed=1";

  var root = document.createElement("div");
  root.id = ROOT_ID;
  root.style.position = "fixed";
  root.style.right = "20px";
  root.style.bottom = "20px";
  root.style.zIndex = "2147483000";
  root.style.display = "flex";
  root.style.flexDirection = "column";
  root.style.alignItems = "flex-end";
  root.style.gap = "12px";
  root.style.fontFamily =
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  var panel = document.createElement("div");
  panel.id = "ai-agent-widget-panel";
  panel.style.display = "none";
  panel.style.width = "min(380px, calc(100vw - 32px))";
  panel.style.height = "min(560px, calc(100vh - 104px))";
  panel.style.borderRadius = "14px";
  panel.style.overflow = "hidden";
  panel.style.boxShadow = "0 12px 32px rgba(0, 0, 0, 0.18)";
  panel.style.border = "1px solid #e5e7eb";
  panel.style.backgroundColor = "#ffffff";

  var iframe = document.createElement("iframe");
  iframe.src = iframeSrc;
  iframe.title = "Chat de atendimento";
  iframe.loading = "lazy";
  iframe.style.width = "100%";
  iframe.style.height = "100%";
  iframe.style.border = "0";
  iframe.style.display = "block";

  panel.appendChild(iframe);

  var button = document.createElement("button");
  button.type = "button";
  button.id = "ai-agent-widget-toggle";
  button.textContent = label;
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", label);
  button.style.backgroundColor = accentColor;
  button.style.color = "#ffffff";
  button.style.border = "none";
  button.style.borderRadius = "999px";
  button.style.padding = "12px 18px";
  button.style.fontSize = "14px";
  button.style.fontWeight = "600";
  button.style.cursor = "pointer";
  button.style.boxShadow = "0 6px 20px rgba(0, 0, 0, 0.18)";

  var isOpen = false;

  function setOpen(nextOpen) {
    isOpen = Boolean(nextOpen);
    panel.style.display = isOpen ? "block" : "none";
    button.setAttribute("aria-expanded", isOpen ? "true" : "false");
  }

  button.addEventListener("click", function () {
    setOpen(!isOpen);
  });

  window.addEventListener("message", function (event) {
    if (event.origin !== baseOrigin) {
      return;
    }
    if (event.data && event.data.type === "ai-agent-widget:close") {
      setOpen(false);
    }
  });

  root.appendChild(panel);
  root.appendChild(button);

  function mount() {
    if (!document.getElementById(ROOT_ID) && document.body) {
      document.body.appendChild(root);
    }
  }

  if (document.body) {
    mount();
  } else {
    document.addEventListener("DOMContentLoaded", mount);
  }
})();
