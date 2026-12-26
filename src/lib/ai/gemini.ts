import { getServerEnv } from "@/config/env";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export type GeminiResult =
  | { ok: true; text: string }
  | { ok: false; reason: "not_configured" | "timeout" | "error"; error: string };

export interface GeminiCallOptions {
  prompt: string;
  systemInstruction?: string;
  timeoutMs?: number;
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: "text/plain" | "application/json";
}

export type GeminiTransport = (options: GeminiCallOptions) => Promise<GeminiResult>;

export function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1]!.trim() : trimmed;
}

async function invokeGenerateContent(
  apiKey: string,
  model: string,
  options: GeminiCallOptions
): Promise<{ status: number; result: GeminiResult }> {
  const timeoutMs = options.timeoutMs ?? 6000;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      ...(options.systemInstruction
        ? {
            systemInstruction: {
              parts: [{ text: options.systemInstruction }],
            },
          }
        : {}),
      contents: [
        {
          role: "user",
          parts: [{ text: options.prompt }],
        },
      ],
      generationConfig: {
        temperature: options.temperature ?? 0.2,
        maxOutputTokens: options.maxOutputTokens ?? 256,
        ...(options.responseMimeType
          ? { responseMimeType: options.responseMimeType }
          : {}),
      },
    }),
  });

  if (!response.ok) {
    return {
      status: response.status,
      result: {
        ok: false,
        reason: "error",
        error: `Gemini API returned HTTP ${response.status}`,
      },
    };
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string; thought?: boolean }>;
      };
    }>;
  };

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!text) {
    return {
      status: response.status,
      result: {
        ok: false,
        reason: "error",
        error: "Gemini returned empty text",
      },
    };
  }

  return {
    status: response.status,
    result: { ok: true, text },
  };
}

export async function callGemini(options: GeminiCallOptions): Promise<GeminiResult> {
  const env = getServerEnv();
  if (!env.geminiApiKey) {
    return {
      ok: false,
      reason: "not_configured",
      error: "GEMINI_API_KEY is not configured",
    };
  }

  const configuredModel = env.geminiModel || DEFAULT_GEMINI_MODEL;

  try {
    const primary = await invokeGenerateContent(
      env.geminiApiKey,
      configuredModel,
      options
    );
    if (
      !primary.result.ok &&
      primary.status === 404 &&
      configuredModel !== DEFAULT_GEMINI_MODEL
    ) {
      const fallback = await invokeGenerateContent(
        env.geminiApiKey,
        DEFAULT_GEMINI_MODEL,
        options
      );
      return fallback.result;
    }
    return primary.result;
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      reason: isTimeout ? "timeout" : "error",
      error: err instanceof Error ? err.message : "Unknown Gemini error",
    };
  }
}
