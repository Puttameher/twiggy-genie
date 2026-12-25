import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { CommerceError } from "../lib/errors.js";

export type LlmProvider = "gemini" | "groq" | "openrouter";

export interface ResolvedModel {
  provider: LlmProvider;
  modelId: string;
  model: LanguageModel;
}

const DEFAULT_MODELS: Record<LlmProvider, string> = {
  gemini: "gemini-2.5-flash",
  groq: "llama-3.3-70b-versatile",
  openrouter: "google/gemini-2.5-flash"
};

export function resolveLanguageModel(env: NodeJS.ProcessEnv = process.env): ResolvedModel {
  const rawProvider = (env.LLM_PROVIDER ?? "gemini").trim().toLowerCase();
  const provider: LlmProvider =
    rawProvider === "groq" || rawProvider === "openrouter" ? rawProvider : "gemini";
  const modelId = (env.LLM_MODEL ?? "").trim() || DEFAULT_MODELS[provider];

  if (provider === "gemini") {
    const apiKey = env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new CommerceError(
        "LLM_NOT_CONFIGURED",
        "GEMINI_API_KEY is missing. Set it in .env or switch LLM_PROVIDER to groq/openrouter.",
        503
      );
    }
    const google = createGoogleGenerativeAI({ apiKey });
    return { provider, modelId, model: google(modelId) };
  }

  if (provider === "groq") {
    const apiKey = env.GROQ_API_KEY?.trim();
    if (!apiKey) {
      throw new CommerceError(
        "LLM_NOT_CONFIGURED",
        "GROQ_API_KEY is missing. Set it in .env or switch LLM_PROVIDER to gemini/openrouter.",
        503
      );
    }
    const groq = createGroq({ apiKey });
    return { provider, modelId, model: groq(modelId) };
  }

  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new CommerceError(
      "LLM_NOT_CONFIGURED",
      "OPENROUTER_API_KEY is missing. Set it in .env or switch LLM_PROVIDER to gemini/groq.",
      503
    );
  }
  const openrouter = createOpenAICompatible({
    name: "openrouter",
    baseURL: "https://openrouter.ai/api/v1",
    apiKey
  });
  return { provider, modelId, model: openrouter(modelId) };
}
