import { GoogleGenAI } from "@google/genai";
import { normalizeAudioMimeType } from "./whatsapp.types.js";

export const MAX_AUDIO_BUFFER_BYTES = 5 * 1024 * 1024; // 5 MB

const TRANSCRIPTION_PROMPT =
  "Transcreva exatamente o que é dito neste áudio em português. Retorne apenas a transcrição literal, sem comentários, sem prefixos, sem explicações e sem formatação adicional.";

export class AudioValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AudioValidationError";
  }
}

export interface AudioTranscriptionServiceOptions {
  apiKey?: string | undefined;
  client?: GoogleGenAI;
  model?: string;
}

export class AudioTranscriptionService {
  private readonly client: GoogleGenAI | null;
  private readonly model: string;

  constructor(options: AudioTranscriptionServiceOptions = {}) {
    this.model = options.model ?? "gemini-2.5-flash";
    if (options.client) {
      this.client = options.client;
    } else if (options.apiKey && options.apiKey.trim().length > 0) {
      this.client = new GoogleGenAI({ apiKey: options.apiKey.trim() });
    } else {
      this.client = null;
    }
  }

  async transcribe(buffer: Buffer, mimeType?: string): Promise<string> {
    if (!buffer || buffer.length === 0) {
      throw new AudioValidationError("Audio buffer is empty");
    }

    if (buffer.length > MAX_AUDIO_BUFFER_BYTES) {
      throw new AudioValidationError(
        `Audio size (${buffer.length} bytes) exceeds 5 MB limit`
      );
    }

    if (!this.client) {
      throw new Error("Gemini API key is not configured for audio transcription");
    }

    const normalizedMime = normalizeAudioMimeType(mimeType);
    const base64Data = buffer.toString("base64");

    const response = await this.client.models.generateContent({
      model: this.model,
      contents: [
        {
          role: "user",
          parts: [
            { text: TRANSCRIPTION_PROMPT },
            {
              inlineData: {
                mimeType: normalizedMime,
                data: base64Data
              }
            }
          ]
        }
      ],
      config: {
        temperature: 0
      }
    });

    const text = response.text?.trim() ?? "";
    if (!text) {
      throw new AudioValidationError("Transcription returned empty text");
    }

    return text;
  }
}
