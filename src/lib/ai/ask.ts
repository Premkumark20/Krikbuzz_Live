import { callGemini, GeminiTransport } from "@/lib/ai/gemini";
import { MatchFactSheet } from "@/lib/cricket/stats";

export const INSUFFICIENT_DATA_ANSWER =
  "I don't have enough recorded match data to answer that yet.";

function tryDeterministicAnswer(
  question: string,
  facts: MatchFactSheet,
  userContext?: { userName?: string | null }
): string | null {
  const q = question.toLowerCase().trim();

  // Greetings, assistant identity & capability queries
  if (
    /^(hi|hello|hey|yo|namaste|good morning|good afternoon|good evening|how are you|help|what can you do)[!?. ]*$/i.test(
      q
    ) ||
    /\b(who are you|help me|what can i ask|are you ai|are you an ai|you are ai|are you a bot|are you a chatbot|are you gemini|which ai|what ai)\b/i.test(
      q
    )
  ) {
    const scoreContext =
      facts.totalBallsRecorded > 0
        ? ` Right now ${facts.active.battingTeam} is ${facts.active.totalRuns}/${facts.active.wickets} (${facts.active.overs} ov) against ${facts.active.bowlingTeam}.`
        : ` Waiting for the first delivery in ${facts.teamA} vs ${facts.teamB}.`;
    const isIdentityCheck = /\b(are you|you are ai|which ai|what ai)\b/i.test(q);
    const prefix = isIdentityCheck
      ? `Yes${userContext?.userName ? `, ${userContext.userName}` : ""}! I'm Krikbuzz AI, a database-grounded cricket assistant.`
      : `${userContext?.userName ? `Hello ${userContext.userName}!` : "Hello!"} I'm Krikbuzz AI.`;
    return `${prefix}${scoreContext} Ask me about the score, top scorer, wickets, run rate, extras, or the last over.`;
  }

  // Polite acknowledgements
  if (/^(thanks|thank you|thx|ok|okay|cool|nice|great|awesome)[!?. ]*$/i.test(q)) {
    return `You're welcome! Ask anytime about live scores, batters, bowlers, or over updates for ${facts.teamA} vs ${facts.teamB}.`;
  }

  // Match progression / what happens next (strictly grounded in live match state)
  if (
    /\b(what happen next|what happens next|what'?s next|what is next|what will happen next|when will .* end|how many balls left|overs left|balls remaining)\b/i.test(
      q
    )
  ) {
    if (facts.status === "COMPLETED") {
      return `This match has completed (${facts.innings1.battingTeam} ${facts.innings1.totalRuns}/${facts.innings1.wickets}${facts.innings2 ? ` vs ${facts.innings2.battingTeam} ${facts.innings2.totalRuns}/${facts.innings2.wickets}` : ""}). Next live match starts automatically after the brief 10-second break.`;
    }
    const maxLegal = facts.maxOvers * 6;
    const remainingBalls = Math.max(0, maxLegal - facts.active.legalBalls);
    const nextOver = Math.floor(facts.active.legalBalls / 6) + 2;
    if (facts.currentInnings === 1) {
      return `Innings 1 is live: ${facts.active.battingTeam} is ${facts.active.totalRuns}/${facts.active.wickets} (${facts.active.overs} of ${facts.maxOvers} ov) with ${remainingBalls} legal ball${remainingBalls === 1 ? "" : "s"} left before ${facts.active.bowlingTeam}'s chase in Innings 2. Deliveries arrive every ~2.5s${nextOver <= facts.maxOvers ? `, and Over ${nextOver} predictions are open` : ""}.`;
    }
    const needed =
      facts.targetScore !== null
        ? Math.max(0, facts.targetScore - facts.active.totalRuns)
        : null;
    return `Innings 2 chase is live: ${facts.active.battingTeam} is ${facts.active.totalRuns}/${facts.active.wickets} (${facts.active.overs} of ${facts.maxOvers} ov)${needed !== null ? `, needing ${needed} more run${needed === 1 ? "" : "s"} from ${remainingBalls} legal ball${remainingBalls === 1 ? "" : "s"} to win` : ` with ${remainingBalls} legal ball${remainingBalls === 1 ? "" : "s"} remaining`}. Deliveries arrive every ~2.5s.`;
  }

  // Authenticated user identity queries
  if (/\b(what('?s| is)? my name|who am i|my name)\b/i.test(q)) {
    if (userContext?.userName) {
      return `You are logged in as ${userContext.userName}.`;
    }
    return "You are not logged in yet. Log in or sign up to personalize your fan profile.";
  }

  if (facts.totalBallsRecorded === 0) {
    return INSUFFICIENT_DATA_ANSWER;
  }

  // Reject clearly out-of-scope historical/career questions deterministically
  if (
    /\b(world cup|ipl|career|odi|test match|ipl trophy|net worth|age|wife|birthday|weather|stadium capacity|umpire)\b/i.test(
      q
    )
  ) {
    return INSUFFICIENT_DATA_ANSWER;
  }

  if (/\b(top scorer|highest scorer|most runs|leading run)\b/i.test(q)) {
    if (!facts.topScorer) return INSUFFICIENT_DATA_ANSWER;
    return `${facts.topScorer.name} is the top scorer with ${facts.topScorer.runs} runs off ${facts.topScorer.balls} balls (${facts.topScorer.fours} fours, ${facts.topScorer.sixes} sixes, SR ${facts.topScorer.strikeRate}).`;
  }

  if (/\b(most sixes|most 6s|highest sixes)\b/i.test(q)) {
    if (!facts.mostSixesBatter) {
      return "No sixes have been recorded in this match yet.";
    }
    return `${facts.mostSixesBatter.name} has scored the most sixes with ${facts.mostSixesBatter.sixes} six${facts.mostSixesBatter.sixes > 1 ? "es" : ""}.`;
  }

  if (/\b(top bowler|most wickets|leading wicket)\b/i.test(q)) {
    if (!facts.topBowler) return INSUFFICIENT_DATA_ANSWER;
    return `${facts.topBowler.name} leads the bowling with ${facts.topBowler.wickets} wicket${facts.topBowler.wickets === 1 ? "" : "s"} for ${facts.topBowler.runsConceded} runs in ${facts.topBowler.overs} overs (econ ${facts.topBowler.economy}).`;
  }

  if (/\b(run rate|crr|scoring rate)\b/i.test(q)) {
    return `The current run rate for ${facts.active.battingTeam} is ${facts.active.runRate} runs per over (${facts.active.totalRuns}/${facts.active.wickets} in ${facts.active.overs} overs).`;
  }

  if (/\b(how many balls|balls bowled|deliveries)\b/i.test(q)) {
    return `${facts.active.legalBalls} legal balls have been bowled in innings ${facts.active.innings} (${facts.active.overs} overs), with ${facts.totalBallsRecorded} total deliveries recorded across the match.`;
  }

  if (/\b(how many wickets|wickets fallen|wickets lost)\b/i.test(q)) {
    return `${facts.active.wickets} wicket${facts.active.wickets === 1 ? "" : "s"} have fallen in the current innings (${facts.active.battingTeam} ${facts.active.totalRuns}/${facts.active.wickets} in ${facts.active.overs} overs).`;
  }

  if (
    /\b(how many runs|current score|team score|total runs|score right now)\b/i.test(
      q
    )
  ) {
    return `${facts.active.battingTeam} is on ${facts.active.totalRuns}/${facts.active.wickets} in ${facts.active.overs} overs (innings ${facts.active.innings}, run rate ${facts.active.runRate}).`;
  }

  if (/\b(last over|previous over|recent over)\b/i.test(q)) {
    if (!facts.lastCompletedOver) return INSUFFICIENT_DATA_ANSWER;
    const o = facts.lastCompletedOver;
    return `Innings ${o.innings}, Over ${o.overNumber}: ${o.runs} run${o.runs === 1 ? "" : "s"} and ${o.wickets} wicket${o.wickets === 1 ? "" : "s"} (${o.deliveries.join(", ")}).`;
  }

  if (/\b(last ball|latest ball|recent ball)\b/i.test(q)) {
    if (!facts.lastBall) return INSUFFICIENT_DATA_ANSWER;
    const b = facts.lastBall;
    return `Latest delivery (${b.overNumber - 1}.${b.ballNumber}): ${b.bowler} to ${b.batsman}, ${b.runs} run${b.runs === 1 ? "" : "s"}${b.isWicket ? ` and WICKET (${b.wicketType || "OUT"})` : ""}.`;
  }

  if (/\b(who is batting|batting team|which team is batting)\b/i.test(q)) {
    return `${facts.active.battingTeam} is currently batting against ${facts.active.bowlingTeam} in innings ${facts.active.innings} (${facts.active.totalRuns}/${facts.active.wickets} in ${facts.active.overs} overs).`;
  }

  if (/\b(who is bowling|bowling team|which team is bowling)\b/i.test(q)) {
    return `${facts.active.bowlingTeam} is currently bowling to ${facts.active.battingTeam} in innings ${facts.active.innings}.`;
  }

  if (/\b(extras|wides|no balls|no-balls)\b/i.test(q)) {
    const ex = facts.active.extras;
    return `${facts.active.bowlingTeam} has conceded ${ex.total} extras in innings ${facts.active.innings} (${ex.wides} wides, ${ex.noBalls} no-balls, ${ex.byes} byes, ${ex.legByes} leg-byes).`;
  }

  if (/\b(target|need to win|chase)\b/i.test(q)) {
    if (facts.currentInnings === 2 && facts.targetScore !== null) {
      const needed = Math.max(0, facts.targetScore - facts.active.totalRuns);
      return `${facts.active.battingTeam} needs ${needed} more run${needed === 1 ? "" : "s"} to reach the target of ${facts.targetScore}.`;
    }
    return `It is still innings 1 (${facts.active.battingTeam} ${facts.active.totalRuns}/${facts.active.wickets} in ${facts.active.overs} ov), so the target has not been set yet.`;
  }

  return null;
}

export async function answerMatchQuestion(
  question: string,
  facts: MatchFactSheet,
  transport: GeminiTransport = callGemini,
  userContext?: { userName?: string | null }
): Promise<{ answer: string; groundedBy: "deterministic" | "gemini" }> {
  const deterministic = tryDeterministicAnswer(question, facts, userContext);
  if (deterministic !== null) {
    return { answer: deterministic, groundedBy: "deterministic" };
  }

  const compactFacts = {
    match: {
      title: facts.title,
      teamA: facts.teamA,
      teamB: facts.teamB,
      status: facts.status,
      currentInnings: facts.currentInnings,
      maxOvers: facts.maxOvers,
      targetScore: facts.targetScore,
    },
    activeInnings: {
      innings: facts.active.innings,
      battingTeam: facts.active.battingTeam,
      bowlingTeam: facts.active.bowlingTeam,
      totalRuns: facts.active.totalRuns,
      wickets: facts.active.wickets,
      overs: facts.active.overs,
      legalBalls: facts.active.legalBalls,
      runRate: facts.active.runRate,
      extras: facts.active.extras,
      batters: facts.active.batters,
      bowlers: facts.active.bowlers,
    },
    innings1Summary: {
      battingTeam: facts.innings1.battingTeam,
      totalRuns: facts.innings1.totalRuns,
      wickets: facts.innings1.wickets,
      overs: facts.innings1.overs,
    },
    innings2Summary: facts.innings2
      ? {
          battingTeam: facts.innings2.battingTeam,
          totalRuns: facts.innings2.totalRuns,
          wickets: facts.innings2.wickets,
          overs: facts.innings2.overs,
        }
      : null,
    topScorer: facts.topScorer,
    mostSixesBatter: facts.mostSixesBatter,
    topBowler: facts.topBowler,
    lastCompletedOver: facts.lastCompletedOver,
    loggedInFanName: userContext?.userName ?? null,
  };

  const aiResult = await transport({
    systemInstruction: `You are Krikbuzz Live's grounded cricket match Q&A assistant (Krikbuzz AI). Answer concisely using ONLY the provided JSON match facts. You may greet the user or confirm you are Krikbuzz AI, and you may summarize the current match state or remaining overs, but NEVER invent players, scores, overs, future outcomes, career stats, or external facts. If the JSON does not contain enough recorded data to answer a factual question accurately, respond with exactly: "${INSUFFICIENT_DATA_ANSWER}"`,
    prompt: `Match Facts JSON:\n${JSON.stringify(compactFacts)}\n\nQuestion: ${question}`,
    timeoutMs: 8000,
    temperature: 0,
    maxOutputTokens: 280,
  });

  if (!aiResult.ok) {
    return {
      answer: INSUFFICIENT_DATA_ANSWER,
      groundedBy: "deterministic",
    };
  }

  return {
    answer: aiResult.text.trim(),
    groundedBy: "gemini",
  };
}
