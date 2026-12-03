import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("GET /health", () => {
  it("should return status ok and service name", async () => {
    const app = createApp();

    try {
      const response = await app.inject({
        method: "GET",
        url: "/health"
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        status: "ok",
        service: "ai-agent-platform"
      });
    } finally {
      await app.close();
    }
  });
});

describe("CORS preflight (OPTIONS)", () => {
  it("should respond with 204 and CORS headers for OPTIONS requests with Origin", async () => {
    const app = createApp();
    const origin = "https://ai-agent-platform-gn-sa.vercel.app";

    try {
      const response = await app.inject({
        method: "OPTIONS",
        url: "/api/chat/nelo-advocacia/messages",
        headers: {
          origin
        }
      });

      expect(response.statusCode).toBe(204);
      expect(response.headers["access-control-allow-origin"]).toBe(origin);
      expect(response.headers["vary"]).toBe("Origin");
      expect(response.headers["access-control-allow-methods"]).toBe(
        "GET, POST, PUT, PATCH, DELETE, OPTIONS"
      );
      expect(response.headers["access-control-allow-headers"]).toBe(
        "Content-Type, Authorization, x-api-key, x-admin-api-key, x-visitor-session, x-connect-token"
      );
    } finally {
      await app.close();
    }
  });
});
