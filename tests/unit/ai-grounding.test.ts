import { describe, expect, it } from "vitest";
import { generateGroundedCommentary } from "@/lib/ai/commentary";
import { moderateChatMessage } from "@/lib/ai/moderation";
import { answerMatchQuestion, INSUFFICIENT_DATA_ANSWER } from "@/lib/ai/ask";
import { buildMatchSummary } from "@/lib/cricket/engine";
import { buildMatchFactSheet } from "@/lib/cricket/stats";
import { GeminiTransport } from "@/lib/ai/gemini";
import { BallRecord } from "@/types/cricket";

const sampleBall: BallRecord = {
  id: "b1",
  matchId: "demo",
  seq: 1,
  innings: 1,
  overNumber: 1,
  ballNumber: 1,
  runs: 6,
  batsmanRuns: 6,
  extras: 0,
  extraType: "NONE",
  isLegal: true,
  isWicket: false,
  wicketType: null,
  batsman: "R. Sharma",
  bowler: "M. Starc",
  createdAt: new Date().toISOString(),
};

describe("AI Grounding, Moderation & Fallbacks", () => {
  it("generates commentary via Gemini and falls back gracefully on failure without throwing", async () => {
    const okTransport: GeminiTransport = async () => ({
      ok: true,
      text: "0.1: R. Sharma launches M. Starc over deep midwicket for a massive six!",
    });

    const okResult = await generateGroundedCommentary(
      sampleBall,
      {
        battingTeam: "India",
        bowlingTeam: "Australia",
        totalRuns: 6,
        wickets: 0,
        overs: "0.1",
      },
      okTransport
    );
    expect(okResult.usedFallback).toBe(false);
    expect(okResult.text).toContain("R. Sharma");

    const failingTransport: GeminiTransport = async () => ({
      ok: false,
      reason: "timeout",
      error: "Timed out",
    });

    const fallbackResult = await generateGroundedCommentary(
      sampleBall,
      {
        battingTeam: "India",
        bowlingTeam: "Australia",
        totalRuns: 6,
        wickets: 0,
        overs: "0.1",
      },
      failingTransport
    );
    expect(fallbackResult.usedFallback).toBe(true);
    expect(fallbackResult.text).toContain("SIX!");
    expect(fallbackResult.text).toContain("India 6/0");
  });

  it("answers match questions deterministically from DB facts and refuses unknown data", async () => {
    const emptySummary = buildMatchSummary(
      {
        id: "demo",
        title: "IND vs AUS",
        teamA: "India",
        teamB: "Australia",
        status: "LIVE",
        currentInnings: 1,
        maxOvers: 20,
        targetScore: null,
      },
      []
    );
    const emptyFacts = buildMatchFactSheet(emptySummary, []);
    const emptyAnswer = await answerMatchQuestion("Who is the top scorer?", emptyFacts);
    expect(emptyAnswer.answer).toBe(INSUFFICIENT_DATA_ANSWER);

    const summary = buildMatchSummary(
      {
        id: "demo",
        title: "IND vs AUS",
        teamA: "India",
        teamB: "Australia",
        status: "LIVE",
        currentInnings: 1,
        maxOvers: 20,
        targetScore: null,
      },
      [sampleBall]
    );
    const facts = buildMatchFactSheet(summary, [sampleBall]);

    const scorerRes = await answerMatchQuestion("Who is the top scorer?", facts);
    expect(scorerRes.groundedBy).toBe("deterministic");
    expect(scorerRes.answer).toContain("R. Sharma");
    expect(scorerRes.answer).toContain("6 runs");

    const unknownRes = await answerMatchQuestion(
      "Who won the 2011 World Cup final?",
      facts
    );
    expect(unknownRes.answer).toBe(INSUFFICIENT_DATA_ANSWER);

    const helloRes = await answerMatchQuestion("hello", facts, undefined, {
      userName: "Prem",
    });
    expect(helloRes.answer).toContain("Hello Prem!");
    expect(helloRes.answer).toContain("India");

    const nameRes = await answerMatchQuestion("what my name", facts, undefined, {
      userName: "Prem",
    });
    expect(nameRes.answer).toContain("Prem");

    const anonNameRes = await answerMatchQuestion("what my name", facts);
    expect(anonNameRes.answer).toContain("not logged in");

    const aiIdentityRes = await answerMatchQuestion("you are ai right", facts, undefined, {
      userName: "Prem",
    });
    expect(aiIdentityRes.answer).toContain("Krikbuzz AI");
    expect(aiIdentityRes.answer).toContain("India is 6/0");

    const nextRes = await answerMatchQuestion("what happen next", facts);
    expect(nextRes.answer).toContain("Innings 1 is live");
    expect(nextRes.answer).toContain("119 legal balls left");
  });

  it("rejects abusive chat deterministically and fails safely on AI moderation timeout", async () => {
    const profanity = await moderateChatMessage("You are a total bastard");
    expect(profanity.decision).toBe("rejected");

    const timeoutTransport: GeminiTransport = async () => ({
      ok: false,
      reason: "timeout",
      error: "Moderation timeout",
    });

    const timeoutResult = await moderateChatMessage("Great match!", timeoutTransport);
    expect(timeoutResult.decision).toBe("unavailable");

    const rejectTransport: GeminiTransport = async () => ({
      ok: true,
      text: JSON.stringify({ allowed: false, reason: "Harassment detected" }),
    });

    const rejectedByAi = await moderateChatMessage(
      "Mean personal attack here",
      rejectTransport
    );
    expect(rejectedByAi.decision).toBe("rejected");
  });
});
