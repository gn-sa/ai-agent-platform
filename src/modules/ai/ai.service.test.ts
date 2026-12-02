import type { GoogleGenAI } from "@google/genai";
import type OpenAI from "openai";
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
import { OpenAIProvider } from "./providers/openai.provider.js";

const baseRequest: AIGenerateRequest = {
  model: "gpt-4o-mini",
  instructions: "Be helpful.",
  items: [{ role: "user", content: "Hello" }]
};

describe("AIService and OpenAIProvider", () => {
  it("should select only available providers and return a successful response", async () => {
    const unavailableProvider: AIProvider = {
      name: "gemini",
      isAvailable: () => false,
      generate: vi.fn()
    };

    const mockOpenAIClient = {
      responses: {
        create: vi.fn().mockResolvedValue({
          id: "resp_1",
          model: "gpt-4o-mini",
          output_text: "Hi there!",
          output: [],
          usage: {
            input_tokens: 10,
            output_tokens: 5,
            total_tokens: 15
          }
        })
      }
    } as unknown as OpenAI;

    const openaiProvider = new OpenAIProvider({ client: mockOpenAIClient });
    const aiService = new AIService([unavailableProvider, openaiProvider]);

    expect(aiService.getAvailableProviders()).toEqual(["openai"]);

    const response = await aiService.generate(baseRequest);

    expect(response).toEqual({
      provider: "openai",
      model: "gpt-4o-mini",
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
    const unconfiguredOpenAI = new OpenAIProvider({ apiKey: "" });
    const aiService = new AIService([unconfiguredOpenAI]);

    expect(aiService.getAvailableProviders()).toEqual([]);
    await expect(aiService.generate(baseRequest)).rejects.toThrow(
      NoProviderAvailableError
    );
  });

  it("should fallback to the next available provider on recoverable errors", async () => {
    const primaryProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockRejectedValue(
          new AIProviderError("openai", "RATE_LIMIT_ERROR", true, "Rate limit")
        )
    };

    const secondaryProvider: AIProvider = {
      name: "gemini",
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
      name: "openai",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockRejectedValue(
          new AIProviderError("openai", "PROVIDER_UNAVAILABLE", true, "Down")
        )
    };

    const providerB: AIProvider = {
      name: "groq",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockRejectedValue(
          new AIProviderError("groq", "QUOTA_EXCEEDED", true, "Quota exceeded")
        )
    };

    const aiService = new AIService([providerA, providerB]);

    await expect(aiService.generate(baseRequest)).rejects.toThrow(
      AllProvidersFailedError
    );
  });

  it("should NOT trigger fallback for non-recoverable errors", async () => {
    const primaryProvider: AIProvider = {
      name: "openai",
      isAvailable: () => true,
      generate: vi
        .fn()
        .mockRejectedValue(
          new AIProviderError("openai", "INVALID_REQUEST", false, "Bad model")
        )
    };

    const secondaryProvider: AIProvider = {
      name: "gemini",
      isAvailable: () => true,
      generate: vi.fn()
    };

    const aiService = new AIService([primaryProvider, secondaryProvider]);

    await expect(aiService.generate(baseRequest)).rejects.toThrow(AIProviderError);
    expect(secondaryProvider.generate).not.toHaveBeenCalled();
  });

  it("should map OpenAI HTTP errors and extract function_call items", async () => {
    const mockClient = {
      responses: {
        create: vi
          .fn()
          .mockResolvedValueOnce({
            id: "resp_tool",
            model: "gpt-4o-mini",
            output_text: "",
            output: [
              {
                type: "function_call",
                call_id: "call_123",
                name: "get_current_time",
                arguments: '{"format":"iso"}'
              }
            ]
          })
          .mockRejectedValueOnce({ status: 429, code: "insufficient_quota", message: "Quota" })
          .mockRejectedValueOnce({ status: 401, message: "Invalid key" })
      }
    } as unknown as OpenAI;

    const provider = new OpenAIProvider({ client: mockClient });

    const toolResponse = await provider.generate(baseRequest);
    expect(toolResponse.toolCalls).toEqual([
      {
        callId: "call_123",
        name: "get_current_time",
        rawArguments: '{"format":"iso"}'
      }
    ]);

    await expect(provider.generate(baseRequest)).rejects.toMatchObject({
      code: "QUOTA_EXCEEDED",
      recoverable: true
    });

    await expect(provider.generate(baseRequest)).rejects.toMatchObject({
      code: "AUTHENTICATION_ERROR",
      recoverable: false
    });
  });

  it("should select provider by model compatibility and fail cleanly without sending incompatible models", async () => {
    const openaiClient = {
      responses: {
        create: vi.fn().mockResolvedValue({
          id: "resp_oai",
          model: "gpt-4o-mini",
          output_text: "From OpenAI",
          output: []
        })
      }
    } as unknown as OpenAI;

    const geminiClient = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: "From Gemini",
          functionCalls: []
        })
      }
    } as unknown as GoogleGenAI;

    const openaiProvider = new OpenAIProvider({ client: openaiClient });
    const geminiProvider = new GeminiProvider({ client: geminiClient });

    const aiService = new AIService([openaiProvider, geminiProvider]);

    const geminiResponse = await aiService.generate({
      ...baseRequest,
      model: "gemini-2.5-flash"
    });
    expect(geminiResponse.provider).toBe("gemini");
    expect(geminiResponse.outputText).toBe("From Gemini");
    expect(openaiClient.responses.create).not.toHaveBeenCalled();

    const openaiResponse = await aiService.generate({
      ...baseRequest,
      model: "gpt-4o-mini"
    });
    expect(openaiResponse.provider).toBe("openai");
    expect(openaiResponse.outputText).toBe("From OpenAI");

    // Se nenhum provider compatível estiver disponível, retorna NoProviderAvailableError
    const onlyOpenAI = new AIService([openaiProvider]);
    await expect(
      onlyOpenAI.generate({ ...baseRequest, model: "gemini-2.5-flash" })
    ).rejects.toThrow(NoProviderAvailableError);
  });

  it("should initialize app without OPENAI_API_KEY when only GEMINI_API_KEY is configured", async () => {
    const app = createApp({
      openAiApiKey: undefined,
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

  it("should list model catalog reflecting runtime availability of Gemini and OpenAI providers", () => {
    const onlyGemini = new AIService([
      new GeminiProvider({ apiKey: "test-gemini-key" }),
      new OpenAIProvider({ apiKey: "" })
    ]);
    const geminiCatalog = onlyGemini.listModelCatalog();
    expect(geminiCatalog.length).toBeGreaterThanOrEqual(2);
    expect(
      geminiCatalog.filter((m) => m.provider === "gemini").every((m) => m.available)
    ).toBe(true);
    expect(
      geminiCatalog.filter((m) => m.provider === "openai").every((m) => !m.available)
    ).toBe(true);

    const onlyOpenAI = new AIService([
      new GeminiProvider({ apiKey: undefined }),
      new OpenAIProvider({ apiKey: "test-openai-key" })
    ]);
    const openAICatalog = onlyOpenAI.listModelCatalog();
    expect(
      openAICatalog.filter((m) => m.provider === "gemini").every((m) => !m.available)
    ).toBe(true);
    expect(
      openAICatalog.filter((m) => m.provider === "openai").every((m) => m.available)
    ).toBe(true);

    const noneConfigured = new AIService([
      new GeminiProvider({ apiKey: undefined }),
      new OpenAIProvider({ apiKey: undefined })
    ]);
    expect(noneConfigured.listModelCatalog().every((m) => !m.available)).toBe(true);
  });
});
