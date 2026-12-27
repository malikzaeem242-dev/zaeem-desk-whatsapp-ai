import OpenAI from "openai";

export const GEMINI_OPENAI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai";
export const DEFAULT_GEMINI_MODEL = "gemini-3-flash-preview";

export type OpenAIClientOptions = {
  apiKey?: string | null;
  baseURL?: string | null;
};

export function normalizeGeminiModel(model?: string | null): string {
  const trimmed = (model || "").trim();
  const lower = trimmed.toLowerCase();
  if (
    !trimmed ||
    !lower.startsWith("gemini") ||
    lower.startsWith("gemini-2.5") ||
    lower.startsWith("gemini-2.0") ||
    lower.startsWith("gemini-1.") ||
    lower === "gemini-3.0-flash" ||
    lower === "gemini-3.8-flash"
  ) {
    return DEFAULT_GEMINI_MODEL;
  }
  return trimmed;
}

export function resolveOpenAIConfig(options?: OpenAIClientOptions) {
  const rawKey =
    options?.apiKey?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    process.env.OPENAI_API_KEY?.trim() ||
    "";
  const apiKey = rawKey.startsWith("sk-") ? "" : rawKey;
  const baseURL = GEMINI_OPENAI_BASE_URL;
  return { apiKey, baseURL };
}

export function createOpenAIClient(options?: OpenAIClientOptions): OpenAI {
  const { apiKey, baseURL } = resolveOpenAIConfig(options);
  if (!apiKey) {
    throw new Error(
      "No Gemini Studio API key configured. Add your Gemini API key in Settings.",
    );
  }
  return new OpenAI({
    apiKey,
    baseURL,
  });
}

let cachedDefaultClient: OpenAI | null = null;
let cachedKey = "";
let cachedBase = "";

function getDefaultClient(): OpenAI {
  const { apiKey, baseURL } = resolveOpenAIConfig();
  if (!cachedDefaultClient || cachedKey !== apiKey || cachedBase !== baseURL) {
    cachedDefaultClient = createOpenAIClient({ apiKey, baseURL });
    cachedKey = apiKey;
    cachedBase = baseURL;
  }
  return cachedDefaultClient;
}

export const openai: OpenAI = new Proxy({} as OpenAI, {
  get(_target, prop, receiver) {
    const client = getDefaultClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
