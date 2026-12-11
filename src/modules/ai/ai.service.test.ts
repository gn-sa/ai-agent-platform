import type { GoogleGenAI } from "@google/genai";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import {
  AIProviderError,
  AllProvidersFailedError,
  NoProviderAvailableError
} from "./ai.errors.js";
import { AIService } from "./ai.service.js";
import type { AIGenerateRequest, AIProvider } from "./ai.types.js";
import { GeminiProvider } from "./providers/gemini.provider.js";

const baseRequest: AIGenerateRequest = {
  model: "gemini-2.5-flash",
  instructions: "Be helpful.",
  items: [{ role: "user", content: "Hello" }]
};

describe("AIService and GeminiProvider", () => {
  it("should select only available providers and return a successful response", async () => {
    const unavailableProvider: AIProvider = {
      name: "gemini-backup",
      isAvailable: () => false,
      generate: vi.fn()
    };

    const mockGeminiClient = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: "Hi there!",
          functionCalls: [],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 5,
            totalTokenCount: 15
          }
        })
      }
    } as unknown as GoogleGenAI;

    const geminiProvider = new GeminiProvider({ client: mockGeminiClient });
    const aiService = new AIService([unavailableProvider, geminiProvider]);

    expect(aiService.getAvailableProviders()).toEqual(["gemini"]);

    const response = await aiService.generate(baseRequest);

    expect(response).toEqual({
      provider: "gemini",
      model: "gemini-2.5-flash",
      outputText: "Hi there!",
      toolCalls: [],
      usage: {
        inputTokens: 10,
        outputTokens: 5,
        totalTokens: 15
      }
    });
    expect(unavailableProvider.generate).not.toHaveBeenCalled();
  });

  it("should throw NoProviderAvailableError when no provider is configured", async () => {
    const unconfiguredGemini = new GeminiProvider({ apiKey: "" });
    const aiService = new AIService([unconfiguredGemini]);

    expect(aiService.getAvailableProviders()).toEqual([]);
    await expect(aiService.generate(baseRequest)).rejects.toThrow(
      NoProviderAvailableError
    );
  });

  it("should fallback to the next available provider on recoverable errors", async () => {
    const primaryProvider: AIProvider = {
      name: "gemini",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockRejectedValue(
          new AIProviderError("gemini", "RATE_LIMIT_ERROR", true, "Rate limit")
        )
    };

    const secondaryProvider: AIProvider = {
      name: "gemini-secondary",
      isAvailable: () => true,
      generate: vi.fn().mockResolvedValue({
        provider: "gemini",
        model: "gemini-2.5-flash",
        outputText: "Fallback answer",
        toolCalls: []
      })
    };

    const aiService = new AIService([primaryProvider, secondaryProvider]);
    const response = await aiService.generate(baseRequest);

    expect(response.provider).toBe("gemini");
    expect(response.outputText).toBe("Fallback answer");
    expect(primaryProvider.generate).toHaveBeenCalledTimes(1);
    expect(secondaryProvider.generate).toHaveBeenCalledTimes(1);
  });

  it("should throw AllProvidersFailedError when every available provider fails recoverably", async () => {
    const providerA: AIProvider = {
      name: "gemini",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockRejectedValue(
          new AIProviderError("gemini", "PROVIDER_UNAVAILABLE", true, "Down")
        )
    };

    const providerB: AIProvider = {
      name: "gemini-backup",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockRejectedValue(
          new AIProviderError("gemini", "QUOTA_EXCEEDED", true, "Quota exceeded")
        )
    };

    const aiService = new AIService([providerA, providerB]);

    await expect(aiService.generate(baseRequest)).rejects.toThrow(
      AllProvidersFailedError
    );
  });

  it("should NOT trigger fallback for non-recoverable errors", async () => {
    const primaryProvider: AIProvider = {
      name: "gemini",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockRejectedValue(
          new AIProviderError("gemini", "INVALID_REQUEST", false, "Bad model")
        )
    };

    const secondaryProvider: AIProvider = {
      name: "gemini-backup",
      isAvailable: () => true,
      generate: vi.fn()
    };

    const aiService = new AIService([primaryProvider, secondaryProvider]);

    await expect(aiService.generate(baseRequest)).rejects.toThrow(AIProviderError);
    expect(secondaryProvider.generate).not.toHaveBeenCalled();
  });

  it("should select provider by model compatibility and fail cleanly for unsupported models", async () => {
    const geminiClient = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: "From Gemini",
          functionCalls: []
        })
      }
    } as unknown as GoogleGenAI;

    const geminiProvider = new GeminiProvider({ client: geminiClient });
    const aiService = new AIService([geminiProvider]);

    const geminiResponse = await aiService.generate({
      ...baseRequest,
      model: "gemini-2.5-flash"
    });
    expect(geminiResponse.provider).toBe("gemini");
    expect(geminiResponse.outputText).toBe("From Gemini");

    await expect(
      aiService.generate({ ...baseRequest, model: "unsupported-model" })
    ).rejects.toThrow(NoProviderAvailableError);
  });

  it("should initialize app with only GEMINI_API_KEY configured", async () => {
    const app = createApp({
      geminiApiKey: "test-gemini-only-key"
    });

    try {
      const res = await app.inject({
        method: "GET",
        url: "/health"
      });
      expect(res.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("should list model catalog reflecting runtime availability of Gemini provider", () => {
    const configured = new AIService([
      new GeminiProvider({ apiKey: "test-gemini-key" })
    ]);
    const availableCatalog = configured.listModelCatalog();
    expect(availableCatalog.length).toBeGreaterThanOrEqual(2);
    expect(
      availableCatalog.every((m) => m.provider === "gemini" && m.available)
    ).toBe(true);

    const noneConfigured = new AIService([
      new GeminiProvider({ apiKey: undefined })
    ]);
    const unavailableCatalog = noneConfigured.listModelCatalog();
    expect(unavailableCatalog.every((m) => m.provider === "gemini" && !m.available)).toBe(true);
  });

  it("should chain to a secondary provider when GeminiProvider fails recoverably after retries and fallback", async () => {
    const generateContentMock = vi
      .fn()
      .mockRejectedValue({ status: 503, message: "Gemini completely down" });

    const mockClient = {
      models: { generateContent: generateContentMock }
    } as unknown as GoogleGenAI;

    const geminiProvider = new GeminiProvider({
      client: mockClient,
      fallbackModel: "gemini-2.5-flash-lite",
      retryDelaysMs: [1, 1],
      logger: { warn: vi.fn() }
    });

    const secondaryProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi.fn().mockResolvedValue({
        provider: "openai",
        model: "gpt-4o-mini",
        outputText: "Handled by OpenAI",
        toolCalls: []
      })
    };

    const aiService = new AIService([geminiProvider, secondaryProvider]);
    const response = await aiService.generate(baseRequest);

    expect(generateContentMock).toHaveBeenCalledTimes(4);
    expect(secondaryProvider.generate).toHaveBeenCalledTimes(1);
    expect(response.provider).toBe("openai");
    expect(response.outputText).toBe("Handled by OpenAI");
  });
});
