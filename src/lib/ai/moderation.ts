import {
  callGemini,
  GeminiTransport,
  stripJsonCodeFence,
} from "@/lib/ai/gemini";

export type ModerationResult =
  | { decision: "approved" }
  | { decision: "rejected"; reason: string }
  | { decision: "unavailable"; reason: string };

const BLOCKED_PATTERNS: RegExp[] = [
  /\b(fuck|shit|bitch|asshole|bastard|dick|cunt|slut|whore)\b/i,
  /\b(kill yourself|kys|i will kill|bomb|terrorist)\b/i,
  /\b(nigger|faggot|retard|chutiya|madarchod|behenchod)\b/i,
  /(https?:\/\/\S+){2,}/i,
];

export function runDeterministicModeration(text: string): {
  safe: boolean;
  reason?: string;
} {
  const trimmed = text.trim();
  if (!trimmed) {
    return { safe: false, reason: "Message cannot be empty" };
  }
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        safe: false,
        reason: "Message violates community safety guidelines",
      };
    }
  }
  // Excessive repeated character spam
  if (/(.)\1{14,}/.test(trimmed)) {
    return { safe: false, reason: "Spam or repeated character flooding detected" };
  }
  return { safe: true };
}

export async function moderateChatMessage(
  text: string,
  transport: GeminiTransport = callGemini
): Promise<ModerationResult> {
  const deterministic = runDeterministicModeration(text);
  if (!deterministic.safe) {
    return {
      decision: "rejected",
      reason: deterministic.reason || "Message rejected by safety filter",
    };
  }

  const aiResult = await transport({
    systemInstruction:
      'You are a strict sports chat moderator. Classify whether the user message is safe for a public cricket fan chat. Reject hate speech, harassment, slurs, profanity, threats, sexual content, or scam links. Respond ONLY with JSON: {"allowed": boolean, "reason": string}.',
    prompt: `Fan chat message: ${JSON.stringify(text)}`,
    timeoutMs: 3500,
    temperature: 0,
    maxOutputTokens: 80,
    responseMimeType: "application/json",
  });

  if (!aiResult.ok) {
    if (aiResult.reason === "not_configured") {
      // Deterministic safety filter already passed when Gemini key is unconfigured
      return { decision: "approved" };
    }
    // Fail safely when AI moderation times out or errors
    return {
      decision: "unavailable",
      reason: "Chat moderation check timed out or failed; message was not posted",
    };
  }

  try {
    const parsed = JSON.parse(stripJsonCodeFence(aiResult.text)) as {
      allowed?: boolean;
      reason?: string;
    };
    if (parsed.allowed === false) {
      return {
        decision: "rejected",
        reason: parsed.reason || "Message flagged by AI moderation",
      };
    }
    if (parsed.allowed === true) {
      return { decision: "approved" };
    }
    return {
      decision: "unavailable",
      reason: "Invalid moderation response received",
    };
  } catch {
    return {
      decision: "unavailable",
      reason: "Unable to parse moderation result safely",
    };
  }
}
