import { callGemini, GeminiTransport } from "@/lib/ai/gemini";
import { BallRecord } from "@/types/cricket";

export interface CommentaryContext {
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  overs: string;
}

export function buildDeterministicCommentary(
  ball: BallRecord,
  context: CommentaryContext
): string {
  const overLabel = `${ball.overNumber - 1}.${ball.ballNumber}`;
  const scoreLabel = `${context.battingTeam} ${context.totalRuns}/${context.wickets} (${context.overs} ov)`;

  if (ball.isWicket) {
    return `${overLabel}: WICKET! ${ball.bowler} dismisses ${ball.batsman} (${ball.wicketType || "OUT"}). ${scoreLabel}.`;
  }
  if (ball.extraType === "WIDE") {
    return `${overLabel}: Wide delivery from ${ball.bowler}, ${ball.runs} extra run${ball.runs > 1 ? "s" : ""} added. ${scoreLabel}.`;
  }
  if (ball.extraType === "NO_BALL") {
    return `${overLabel}: No-ball by ${ball.bowler}! ${ball.batsman} picks up ${ball.batsmanRuns} off the bat (${ball.runs} total). ${scoreLabel}.`;
  }
  if (ball.batsmanRuns === 6) {
    return `${overLabel}: SIX! ${ball.batsman} launches ${ball.bowler} over the ropes! ${scoreLabel}.`;
  }
  if (ball.batsmanRuns === 4) {
    return `${overLabel}: FOUR! ${ball.batsman} finds the boundary off ${ball.bowler}. ${scoreLabel}.`;
  }
  if (ball.runs === 0) {
    return `${overLabel}: Dot ball, tight bowling from ${ball.bowler} to ${ball.batsman}. ${scoreLabel}.`;
  }
  return `${overLabel}: ${ball.batsman} takes ${ball.runs} run${ball.runs > 1 ? "s" : ""} off ${ball.bowler}. ${scoreLabel}.`;
}

export async function generateGroundedCommentary(
  ball: BallRecord,
  context: CommentaryContext,
  transport: GeminiTransport = callGemini
): Promise<{ text: string; usedFallback: boolean }> {
  const facts = {
    overLabel: `${ball.overNumber - 1}.${ball.ballNumber}`,
    innings: ball.innings,
    batsman: ball.batsman,
    bowler: ball.bowler,
    runs: ball.runs,
    batsmanRuns: ball.batsmanRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    teamScore: `${context.battingTeam} ${context.totalRuns}/${context.wickets} (${context.overs} ov)`,
  };

  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const result = await transport({
      systemInstruction:
        "You are a concise cricket commentator. Write exactly ONE lively sentence of commentary using ONLY the provided JSON ball facts. Never invent player names, career stats, milestones, or events not present in the JSON.",
      prompt: `Ball facts JSON:\n${JSON.stringify(facts)}`,
      timeoutMs: 4500,
      temperature: 0.3,
      maxOutputTokens: 90,
    });

    if (result.ok) {
      const cleaned = result.text.replace(/\s+/g, " ").trim();
      if (cleaned.length >= 10 && cleaned.length <= 260) {
        return { text: cleaned, usedFallback: false };
      }
    } else if (result.reason === "not_configured") {
      break;
    }

    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  return {
    text: buildDeterministicCommentary(ball, context),
    usedFallback: true,
  };
}
