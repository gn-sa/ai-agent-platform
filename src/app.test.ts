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
