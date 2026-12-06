import { GoogleGenAI } from "@google/genai";

const DEPRECATED_PREFIXES = [
  "gemini-1.5",
  "gemini-1.0",
  "gemini-pro",
  "gemini-2.0",
];

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

export function resolveApiKey(): string | null {
  const key = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    ""
  ).trim();
  return key.length > 0 ? key : null;
}

export function resolveModel(envVarName?: string): string {
  const candidate = (
    (envVarName ? process.env[envVarName] : undefined) ||
    process.env.GEMINI_MODEL ||
    DEFAULT_GEMINI_MODEL
  ).trim();

  if (!candidate) return DEFAULT_GEMINI_MODEL;

  const lower = candidate.toLowerCase();
  if (DEPRECATED_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return DEFAULT_GEMINI_MODEL;
  }

  return candidate;
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = resolveApiKey();
  if (!apiKey) {
    throw new Error(
      "Gemini API key not configured. Add GEMINI_API_KEY or GOOGLE_API_KEY to your .env file or Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export async function generateText(
  systemInstruction: string,
  prompt: string,
  envModelVar?: string
): Promise<string> {
  const ai = getGeminiClient();
  const model = resolveModel(envModelVar);

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction,
    },
  });

  const text = (response.text ?? "").trim();
  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }
  return text;
}

export async function generateJson<T>(
  systemInstruction: string,
  prompt: string,
  envModelVar?: string
): Promise<T> {
  const ai = getGeminiClient();
  const model = resolveModel(envModelVar);

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction:
        systemInstruction +
        "\n\nReturn ONLY a single valid JSON object with no markdown fences or extra commentary.",
      responseMimeType: "application/json",
    },
  });

  const raw = (response.text ?? "").trim();
  if (!raw) {
    throw new Error("Gemini returned an empty JSON response.");
  }

  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error("Failed to parse structured JSON from Gemini response.");
  }
}
