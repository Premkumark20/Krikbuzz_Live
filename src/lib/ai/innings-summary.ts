import {
  callGemini,
  GeminiTransport,
  stripJsonCodeFence,
} from "@/lib/ai/gemini";
import { calculateInningsScoreboard } from "@/lib/cricket/engine";
import { BallRecord } from "@/types/cricket";

export async function generateInningsSummaryContent(
  match: { teamA: string; teamB: string },
  innings: number,
  balls: BallRecord[],
  transport: GeminiTransport = callGemini
): Promise<{ summary: string; highlights: string[] }> {
  const battingTeam = innings === 1 ? match.teamA : match.teamB;
  const bowlingTeam = innings === 1 ? match.teamB : match.teamA;
  const board = calculateInningsScoreboard(balls, innings, battingTeam, bowlingTeam);

  const topBatter = [...board.batters].sort((a, b) => b.runs - a.runs)[0];
  const topBowler = [...board.bowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
  )[0];
  const totalFours = board.batters.reduce((sum, b) => sum + b.fours, 0);
  const totalSixes = board.batters.reduce((sum, b) => sum + b.sixes, 0);

  const deterministicHighlights = [
    `${battingTeam} finished innings ${innings} at ${board.totalRuns}/${board.wickets} in ${board.overs} overs (RR ${board.runRate}).`,
    topBatter
      ? `Top batter: ${topBatter.name} scored ${topBatter.runs} (${topBatter.balls}b, ${topBatter.fours}x4, ${topBatter.sixes}x6).`
      : `Total boundaries: ${totalFours} fours and ${totalSixes} sixes.`,
    topBowler
      ? `Bowling standout: ${topBowler.name} took ${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} overs.`
      : `Extras conceded: ${board.extras.total}.`,
  ];

  const deterministicSummary = `${battingTeam} posted ${board.totalRuns}/${board.wickets} in ${board.overs} overs against ${bowlingTeam}, hitting ${totalFours} fours and ${totalSixes} sixes.`;

  const aiResult = await transport({
    systemInstruction:
      'Summarize the cricket innings concisely using ONLY the provided JSON facts. Return JSON: {"summary": string, "highlights": [string, string, string]}.',
    prompt: JSON.stringify({
      innings,
      battingTeam,
      bowlingTeam,
      totalRuns: board.totalRuns,
      wickets: board.wickets,
      overs: board.overs,
      runRate: board.runRate,
      totalFours,
      totalSixes,
      topBatter,
      topBowler,
    }),
    timeoutMs: 5000,
    temperature: 0.2,
    maxOutputTokens: 250,
    responseMimeType: "application/json",
  });

  if (!aiResult.ok) {
    return {
      summary: deterministicSummary,
      highlights: deterministicHighlights,
    };
  }

  try {
    const parsed = JSON.parse(stripJsonCodeFence(aiResult.text)) as {
      summary?: string;
      highlights?: string[];
    };
    if (
      typeof parsed.summary === "string" &&
      parsed.summary.trim().length > 10 &&
      Array.isArray(parsed.highlights) &&
      parsed.highlights.length >= 3
    ) {
      return {
        summary: parsed.summary.trim(),
        highlights: parsed.highlights.slice(0, 3).map((h) => String(h)),
      };
    }
  } catch {
    // Fall back to deterministic summary
  }

  return {
    summary: deterministicSummary,
    highlights: deterministicHighlights,
  };
}
