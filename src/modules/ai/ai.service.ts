import {
  AIProviderError,
  AllProvidersFailedError,
  NoProviderAvailableError
} from "./ai.errors.js";
import type {
  AIGenerateRequest,
  AIGenerateResponse,
  AIModelCatalogItem,
  AIProvider,
  AIProviderName
} from "./ai.types.js";

export const RECOMMENDED_AI_MODELS: ReadonlyArray<{
  id: string;
  provider: AIProviderName;
}> = [
  { id: "gemini-2.5-flash", provider: "gemini" },
  { id: "gemini-2.0-flash", provider: "gemini" },
  { id: "gemini-1.5-flash", provider: "gemini" },
  { id: "gpt-4o-mini", provider: "openai" },
  { id: "gpt-4o", provider: "openai" }
];

export class AIService {
  private readonly providers: AIProvider[];

  constructor(providers: AIProvider[]) {
    this.providers = providers;
  }

  getAvailableProviders(): AIProviderName[] {
    return this.providers
      .filter((provider) => provider.isAvailable())
      .map((provider) => provider.name);
  }

  listModelCatalog(): AIModelCatalogItem[] {
    return RECOMMENDED_AI_MODELS.map((entry) => ({
      id: entry.id,
      provider: entry.provider,
      available: this.providers.some(
        (provider) =>
          provider.name === entry.provider &&
          provider.isAvailable() &&
          (provider.supportsModel ? provider.supportsModel(entry.id) : true)
      )
    }));
  }

  async generate(
    request: AIGenerateRequest,
    preferredOrder?: AIProviderName[]
  ): Promise<AIGenerateResponse> {
    const orderedProviders = this.resolveOrderedProviders(
      request.model,
      preferredOrder
    );

    if (orderedProviders.length === 0) {
      throw new NoProviderAvailableError();
    }

    const recoverableErrors: AIProviderError[] = [];

    for (const provider of orderedProviders) {
      try {
        return await provider.generate(request);
      } catch (error) {
        if (error instanceof AIProviderError) {
          if (!error.recoverable) {
            throw error;
          }

          recoverableErrors.push(error);
          continue;
        }

        throw error;
      }
    }

    throw new AllProvidersFailedError(recoverableErrors);
  }

  private resolveOrderedProviders(
    model: string,
    preferredOrder?: AIProviderName[]
  ): AIProvider[] {
    const available = this.providers.filter(
      (provider) =>
        provider.isAvailable() &&
        (provider.supportsModel ? provider.supportsModel(model) : true)
    );

    if (!preferredOrder || preferredOrder.length === 0) {
      return available;
    }

    const byName = new Map<AIProviderName, AIProvider>();
    for (const provider of available) {
      byName.set(provider.name, provider);
    }

    const ordered: AIProvider[] = [];
    for (const name of preferredOrder) {
      const provider = byName.get(name);
      if (provider) {
        ordered.push(provider);
        byName.delete(name);
      }
    }

    for (const remaining of byName.values()) {
      ordered.push(remaining);
    }

    return ordered;
  }
}
