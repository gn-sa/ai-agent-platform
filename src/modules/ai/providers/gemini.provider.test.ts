import type { GoogleGenAI } from "@google/genai";
import { describe, expect, it, vi } from "vitest";
import { GeminiProvider } from "./gemini.provider.js";

describe("GeminiProvider", () => {
  it("should report availability based on API key or injected client", () => {
    expect(new GeminiProvider().isAvailable()).toBe(false);
    expect(new GeminiProvider({ apiKey: "   " }).isAvailable()).toBe(false);
    expect(new GeminiProvider({ apiKey: "test-gemini-key" }).isAvailable()).toBe(true);
  });

  it("should declare compatibility with Gemini 2.5/2.0/1.5 and exclude Gemini 3 and OpenAI models", () => {
    const provider = new GeminiProvider({ apiKey: "test-key" });

    expect(provider.supportsModel("gemini-2.5-flash")).toBe(true);
    expect(provider.supportsModel("gemini-2.5-pro")).toBe(true);
    expect(provider.supportsModel("gemini-2.0-flash")).toBe(true);
    expect(provider.supportsModel("gemini-1.5-pro")).toBe(true);

    expect(provider.supportsModel("gemini-3-flash-preview")).toBe(false);
    expect(provider.supportsModel("gpt-4o-mini")).toBe(false);
  });

  it("should generate text with systemInstruction and conversation history", async () => {
    const generateContentMock = vi.fn().mockResolvedValue({
      text: "Claro, posso ajudar!",
      functionCalls: undefined,
      usageMetadata: {
        promptTokenCount: 15,
        candidatesTokenCount: 6,
        totalTokenCount: 21
      }
    });

    const mockClient = {
      models: { generateContent: generateContentMock }
    } as unknown as GoogleGenAI;

    const provider = new GeminiProvider({ client: mockClient });

    const response = await provider.generate({
      model: "gemini-2.5-flash",
      instructions: "Seja cordial.",
      items: [
        { role: "user", content: "Oi" },
        { role: "assistant", content: "Olá!" },
        { role: "user", content: "Pode me ajudar?" }
      ]
    });

    expect(response).toEqual({
      provider: "gemini",
      model: "gemini-2.5-flash",
      outputText: "Claro, posso ajudar!",
      toolCalls: [],
      usage: {
        inputTokens: 15,
        outputTokens: 6,
        totalTokens: 21
      }
    });

    expect(generateContentMock).toHaveBeenCalledWith({
      model: "gemini-2.5-flash",
      contents: [
        { role: "user", parts: [{ text: "Oi" }] },
        { role: "model", parts: [{ text: "Olá!" }] },
        { role: "user", parts: [{ text: "Pode me ajudar?" }] }
      ],
      config: {
        systemInstruction: "Seja cordial.",
        temperature: 0.2
      }
    });
  });

  it("should pass functionDeclarations, extract functionCalls, and send functionResponse", async () => {
    const generateContentMock = vi
      .fn()
      .mockResolvedValueOnce({
        text: undefined,
        functionCalls: [
          {
            id: "call_gem_1",
            name: "get_current_time",
            args: { format: "iso" }
          }
        ]
      })
      .mockResolvedValueOnce({
        text: "Agora são 17:40.",
        functionCalls: []
      });

    const mockClient = {
      models: { generateContent: generateContentMock }
    } as unknown as GoogleGenAI;

    const provider = new GeminiProvider({ client: mockClient });

    const tools = [
      {
        name: "get_current_time",
        description: "Returns current time.",
        parameters: { type: "object", properties: { format: { type: "string" } } }
      }
    ];

    const first = await provider.generate({
      model: "gemini-2.5-flash",
      instructions: "Use tools when needed.",
      items: [{ role: "user", content: "Que horas são?" }],
      tools
    });

    expect(first.outputText).toBe("");
    expect(first.toolCalls).toEqual([
      {
        callId: "call_gem_1",
        name: "get_current_time",
        rawArguments: '{"format":"iso"}'
      }
    ]);

    expect(generateContentMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        config: {
          systemInstruction: "Use tools when needed.",
          temperature: 0.2,
          tools: [
            {
              functionDeclarations: [
                {
                  name: "get_current_time",
                  description: "Returns current time.",
                  parametersJsonSchema: tools[0]!.parameters
                }
              ]
            }
          ]
        }
      })
    );

    const second = await provider.generate({
      model: "gemini-2.5-flash",
      instructions: "Use tools when needed.",
      items: [
        { role: "user", content: "Que horas são?" },
        { role: "assistant_tool_calls", toolCalls: first.toolCalls },
        {
          role: "tool_result",
          callId: "call_gem_1",
          name: "get_current_time",
          output: '{"value":"2026-12-01T17:40:00Z"}'
        }
      ],
      tools
    });

    expect(second.outputText).toBe("Agora são 17:40.");
    expect(generateContentMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        config: expect.objectContaining({
          temperature: 0.2
        }),
        contents: [
          { role: "user", parts: [{ text: "Que horas são?" }] },
          {
            role: "model",
            parts: [
              {
                functionCall: {
                  name: "get_current_time",
                  args: { format: "iso" }
                }
              }
            ]
          },
          {
            role: "user",
            parts: [
              {
                functionResponse: {
                  name: "get_current_time",
                  response: { value: "2026-12-01T17:40:00Z" }
                }
              }
            ]
          }
        ]
      })
    );
  });

  it("should map HTTP errors 401, 403, 400, 404, 429 and 5xx properly", async () => {
    const generateContentMock = vi
      .fn()
      .mockRejectedValueOnce({ status: 401, message: "Unauthorized" })
      .mockRejectedValueOnce({ status: 403, message: "Forbidden" })
      .mockRejectedValueOnce({ status: 400, message: "Bad request" })
      .mockRejectedValueOnce({ status: 404, message: "Model not found" })
      .mockRejectedValueOnce({ status: 429, message: "Too many requests" })
      .mockRejectedValueOnce({ status: 503, message: "Service unavailable" });

    const mockClient = {
      models: { generateContent: generateContentMock }
    } as unknown as GoogleGenAI;

    const provider = new GeminiProvider({
      client: mockClient,
      retryDelaysMs: [],
      fallbackModel: ""
    });
    const req = {
      model: "gemini-2.5-flash",
      instructions: "Help",
      items: [{ role: "user" as const, content: "Oi" }]
    };

    await expect(provider.generate(req)).rejects.toMatchObject({
      provider: "gemini",
      code: "AUTHENTICATION_ERROR",
      recoverable: false
    });
    await expect(provider.generate(req)).rejects.toMatchObject({
      provider: "gemini",
      code: "AUTHENTICATION_ERROR",
      recoverable: false
    });
    await expect(provider.generate(req)).rejects.toMatchObject({
      provider: "gemini",
      code: "INVALID_REQUEST",
      recoverable: false
    });
    await expect(provider.generate(req)).rejects.toMatchObject({
      provider: "gemini",
      code: "INVALID_REQUEST",
      recoverable: false
    });
    await expect(provider.generate(req)).rejects.toMatchObject({
      provider: "gemini",
      code: "RATE_LIMIT_ERROR",
      recoverable: true
    });
    await expect(provider.generate(req)).rejects.toMatchObject({
      provider: "gemini",
      code: "PROVIDER_UNAVAILABLE",
      recoverable: true
    });
  });

  it("should preserve thoughtSignature from candidates parts and sanitize unsupported JSON schema keys", async () => {
    const generateContentMock = vi
      .fn()
      .mockResolvedValueOnce({
        candidates: [
          {
            content: {
              parts: [
                {
                  functionCall: {
                    id: "call_sig_1",
                    name: "check_availability",
                    args: { date: "2026-12-15" }
                  },
                  thoughtSignature: "sig-gemini-abc-123"
                }
              ]
            }
          }
        ]
      })
      .mockResolvedValueOnce({
        text: "Temos 09:00 disponível.",
        candidates: []
      });

    const mockClient = {
      models: { generateContent: generateContentMock }
    } as unknown as GoogleGenAI;

    const provider = new GeminiProvider({ client: mockClient });

    const first = await provider.generate({
      model: "gemini-2.5-flash",
      instructions: "Agende.",
      items: [{ role: "user", content: "Tem horário?" }],
      tools: [
        {
          name: "check_availability",
          description: "Check slots",
          parameters: {
            $schema: "http://json-schema.org/draft-07/schema#",
            type: "object",
            additionalProperties: false,
            properties: { date: { type: "string" } }
          }
        }
      ]
    });

    expect(first.toolCalls).toEqual([
      {
        callId: "call_sig_1",
        name: "check_availability",
        rawArguments: '{"date":"2026-12-15"}',
        thoughtSignature: "sig-gemini-abc-123"
      }
    ]);

    const firstCallConfig = generateContentMock.mock.calls[0][0].config;
    const sentSchema =
      firstCallConfig.tools[0].functionDeclarations[0].parametersJsonSchema;
    expect(sentSchema.$schema).toBeUndefined();
    expect(sentSchema.additionalProperties).toBeUndefined();

    await provider.generate({
      model: "gemini-2.5-flash",
      instructions: "Agende.",
      items: [
        { role: "user", content: "Tem horário?" },
        { role: "assistant_tool_calls", toolCalls: first.toolCalls },
        {
          role: "tool_result",
          callId: "call_sig_1",
          name: "check_availability",
          output: '{"availableSlots":["09:00"]}'
        }
      ]
    });

    const secondContents = generateContentMock.mock.calls[1][0].contents;
    expect(secondContents[1]).toEqual({
      role: "model",
      parts: [
        {
          functionCall: {
            name: "check_availability",
            args: { date: "2026-12-15" }
          },
          thoughtSignature: "sig-gemini-abc-123"
        }
      ]
    });
  });

  it("should retry up to 2 times with backoff on 503 PROVIDER_UNAVAILABLE and succeed", async () => {
    vi.useFakeTimers();
    try {
      const generateContentMock = vi
        .fn()
        .mockRejectedValueOnce({ status: 503, message: "Service unavailable 1" })
        .mockRejectedValueOnce({ status: 503, message: "Service unavailable 2" })
        .mockResolvedValueOnce({
          text: "Recuperado após retry!",
          functionCalls: []
        });

      const mockClient = {
        models: { generateContent: generateContentMock }
      } as unknown as GoogleGenAI;

      const warnSpy = vi.fn();
      const provider = new GeminiProvider({
        client: mockClient,
        logger: { warn: warnSpy }
      });

      const promise = provider.generate({
        model: "gemini-2.5-flash",
        instructions: "Seja breve.",
        items: [{ role: "user", content: "Olá" }]
      });

      await vi.advanceTimersByTimeAsync(600);
      await vi.advanceTimersByTimeAsync(1400);

      const response = await promise;
      expect(response.model).toBe("gemini-2.5-flash");
      expect(response.outputText).toBe("Recuperado após retry!");
      expect(generateContentMock).toHaveBeenCalledTimes(3);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("should switch to GEMINI_FALLBACK_MODEL when primary model persists in 503", async () => {
    const generateContentMock = vi
      .fn()
      .mockRejectedValueOnce({ status: 503, message: "Unavailable 1" })
      .mockRejectedValueOnce({ status: 503, message: "Unavailable 2" })
      .mockRejectedValueOnce({ status: 503, message: "Unavailable 3" })
      .mockResolvedValueOnce({
        text: "Resposta pelo modelo fallback!",
        functionCalls: []
      });

    const mockClient = {
      models: { generateContent: generateContentMock }
    } as unknown as GoogleGenAI;

    const warnSpy = vi.fn();
    const provider = new GeminiProvider({
      client: mockClient,
      fallbackModel: "gemini-2.5-flash-lite",
      retryDelaysMs: [1, 1],
      logger: { warn: warnSpy }
    });

    const response = await provider.generate({
      model: "gemini-2.5-flash",
      instructions: "Seja breve.",
      items: [{ role: "user", content: "Olá" }]
    });

    expect(response.provider).toBe("gemini");
    expect(response.model).toBe("gemini-2.5-flash-lite");
    expect(response.outputText).toBe("Resposta pelo modelo fallback!");
    expect(generateContentMock).toHaveBeenCalledTimes(4);
    expect(generateContentMock).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({ model: "gemini-2.5-flash-lite" })
    );
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("gemini-2.5-flash-lite"),
      expect.objectContaining({
        primaryModel: "gemini-2.5-flash",
        fallbackModel: "gemini-2.5-flash-lite"
      })
    );
  });
});
