import { ExtraType } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { serializeHighlightsForDb } from "@/lib/db/adapter";
import { serializeBall } from "@/lib/db/serializers";
import {
  calculateInningsScoreboard,
  isOverCompleted,
} from "@/lib/cricket/engine";
import { ensureDemoMatch, parseScheduledTimestamp } from "@/server/services/match-service";
import { publishMatchEvent } from "@/server/services/realtime-bridge";
import { scoreCompletedOver } from "@/server/services/prediction-service";
import { enqueueBallCommentary } from "@/server/workers/commentary-worker";
import { generateInningsSummaryContent } from "@/lib/ai/innings-summary";
import { BallRecord } from "@/types/cricket";

const MATCH_WAIT_WINDOW_MS = 10_000;
const MAX_STORED_COMPLETED_MATCHES = 5;
const MIN_SCHEDULE_GAP_HOURS = 3;
const MAX_SCHEDULE_GAP_HOURS = 8;
const MIN_SLOT_GAP_MS = MIN_SCHEDULE_GAP_HOURS * 60 * 60 * 1000;
const MAX_SLOT_GAP_MS = MAX_SCHEDULE_GAP_HOURS * 60 * 60 * 1000;

const UPCOMING_ROTATION: Array<{ title: string; teamA: string; teamB: string }> = [
  { title: "T20 International Series · Match 2", teamA: "England", teamB: "South Africa" },
  { title: "Champions Tri-Series · Match 3", teamA: "New Zealand", teamB: "Pakistan" },
  { title: "Border-Gavaskar T20 Clash", teamA: "India", teamB: "England" },
  { title: "Southern Hemisphere T20", teamA: "Australia", teamB: "South Africa" },
  { title: "Asian Super T20", teamA: "India", teamB: "Sri Lanka" },
  { title: "Northern Derby T20", teamA: "England", teamB: "New Zealand" },
  { title: "India vs Australia — Krikbuzz T20 Live", teamA: "India", teamB: "Australia" },
];

const TEAM_ROSTERS: Record<string, { batters: string[]; bowlers: string[] }> = {
  India: {
    batters: ["R. Sharma", "S. Gill", "V. Kohli", "S. Yadav", "R. Pant", "H. Pandya", "R. Jadeja", "A. Patel", "K. Yadav", "J. Bumrah", "M. Siraj"],
    bowlers: ["J. Bumrah", "M. Siraj", "H. Pandya", "A. Patel", "K. Yadav"],
  },
  Australia: {
    batters: ["T. Head", "M. Marsh", "S. Smith", "G. Maxwell", "M. Stoinis", "T. David", "M. Wade", "P. Cummins", "M. Starc", "A. Zampa", "J. Hazlewood"],
    bowlers: ["M. Starc", "P. Cummins", "J. Hazlewood", "A. Zampa", "G. Maxwell"],
  },
  England: {
    batters: ["J. Buttler", "P. Salt", "W. Jacks", "H. Brook", "L. Livingstone", "S. Curran", "M. Ali", "C. Woakes", "J. Archer", "A. Rashid", "M. Wood"],
    bowlers: ["J. Archer", "M. Wood", "S. Curran", "A. Rashid", "L. Livingstone"],
  },
  "South Africa": {
    batters: ["Q. de Kock", "R. Hendricks", "A. Markram", "H. Klaasen", "D. Miller", "T. Stubbs", "M. Jansen", "K. Maharaj", "K. Rabada", "A. Nortje", "T. Shamsi"],
    bowlers: ["K. Rabada", "A. Nortje", "M. Jansen", "K. Maharaj", "T. Shamsi"],
  },
  "New Zealand": {
    batters: ["F. Allen", "D. Conway", "K. Williamson", "D. Mitchell", "G. Phillips", "M. Chapman", "M. Santner", "T. Southee", "T. Boult", "L. Ferguson", "I. Sodhi"],
    bowlers: ["T. Boult", "L. Ferguson", "T. Southee", "M. Santner", "I. Sodhi"],
  },
  Pakistan: {
    batters: ["M. Rizwan", "B. Azam", "F. Zaman", "S. Ayub", "I. Ahmed", "S. Khan", "I. Wasim", "S. Afridi", "N. Shah", "H. Rauf", "A. Ahmed"],
    bowlers: ["S. Afridi", "N. Shah", "H. Rauf", "S. Khan", "I. Wasim"],
  },
  "Sri Lanka": {
    batters: ["P. Nissanka", "K. Mendis", "C. Asalanka", "S. Samarawickrama", "A. Mathews", "D. Shanaka", "W. Hasaranga", "M. Theekshana", "D. Chameera", "M. Pathirana", "D. Madushanka"],
    bowlers: ["M. Pathirana", "W. Hasaranga", "M. Theekshana", "D. Chameera", "D. Madushanka"],
  },
};

interface GeneratedOutcome {
  runs: number;
  batsmanRuns: number;
  extras: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
}

function pickWeightedOutcome(rng: () => number): GeneratedOutcome {
  const roll = rng();
  if (roll < 0.28) {
    return { runs: 0, batsmanRuns: 0, extras: 0, extraType: "NONE", isLegal: true, isWicket: false, wicketType: null };
  }
  if (roll < 0.62) {
    return { runs: 1, batsmanRuns: 1, extras: 0, extraType: "NONE", isLegal: true, isWicket: false, wicketType: null };
  }
  if (roll < 0.74) {
    return { runs: 2, batsmanRuns: 2, extras: 0, extraType: "NONE", isLegal: true, isWicket: false, wicketType: null };
  }
  if (roll < 0.77) {
    return { runs: 3, batsmanRuns: 3, extras: 0, extraType: "NONE", isLegal: true, isWicket: false, wicketType: null };
  }
  if (roll < 0.88) {
    return { runs: 4, batsmanRuns: 4, extras: 0, extraType: "NONE", isLegal: true, isWicket: false, wicketType: null };
  }
  if (roll < 0.93) {
    return { runs: 6, batsmanRuns: 6, extras: 0, extraType: "NONE", isLegal: true, isWicket: false, wicketType: null };
  }
  if (roll < 0.96) {
    return { runs: 1, batsmanRuns: 0, extras: 1, extraType: "WIDE", isLegal: false, isWicket: false, wicketType: null };
  }
  if (roll < 0.98) {
    const bat = rng() < 0.5 ? 1 : 4;
    return { runs: 1 + bat, batsmanRuns: bat, extras: 1, extraType: "NO_BALL", isLegal: false, isWicket: false, wicketType: null };
  }
  const wicketTypes = ["CAUGHT", "BOWLED", "LBW", "CAUGHT_BEHIND"];
  const wicketType = wicketTypes[Math.floor(rng() * wicketTypes.length)] ?? "CAUGHT";
  return { runs: 0, batsmanRuns: 0, extras: 0, extraType: "NONE", isLegal: true, isWicket: true, wicketType };
}

function selectActivePlayers(
  teamA: string,
  teamB: string,
  innings: number,
  wickets: number,
  overNumber: number
): { batsman: string; bowler: string } {
  const battingTeamName = innings === 1 ? teamA : teamB;
  const bowlingTeamName = innings === 1 ? teamB : teamA;

  const batters = TEAM_ROSTERS[battingTeamName]?.batters ?? TEAM_ROSTERS.India!.batters;
  const bowlers = TEAM_ROSTERS[bowlingTeamName]?.bowlers ?? TEAM_ROSTERS.Australia!.bowlers;

  const strikerIdx = Math.min(wickets, batters.length - 1);
  const nonStrikerIdx = Math.min(wickets + 1, batters.length - 1);
  const useStriker = Math.random() < 0.65;
  const batsman = batters[useStriker ? strikerIdx : nonStrikerIdx] ?? batters[0]!;
  const bowler = bowlers[(overNumber - 1) % bowlers.length] ?? bowlers[0]!;

  return { batsman, bowler };
}

const SLOT_ALIGN_MS = 30 * 60 * 1000; // Align scheduled slots to clean :00 / :30 marks

function getRandomScheduleGapMs(rng: () => number = Math.random): number {
  const spanHours = MAX_SCHEDULE_GAP_HOURS - MIN_SCHEDULE_GAP_HOURS;
  const rawMs = (MIN_SCHEDULE_GAP_HOURS + rng() * spanHours) * 60 * 60 * 1000;
  const aligned = Math.round(rawMs / SLOT_ALIGN_MS) * SLOT_ALIGN_MS;
  return Math.min(MAX_SLOT_GAP_MS, Math.max(MIN_SLOT_GAP_MS, aligned));
}

export async function ensureUpcomingQueue(targetCount = 2): Promise<void> {
  const [liveMatch, existingUpcomingRaw] = await Promise.all([
    prisma.match.findUnique({ where: { id: "demo" } }),
    prisma.match.findMany({
      where: { status: "UPCOMING" },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const now = Date.now();
  const sortedExisting = [...existingUpcomingRaw].sort(
    (a, b) =>
      parseScheduledTimestamp(a.id, a.createdAt) -
      parseScheduledTimestamp(b.id, b.createdAt)
  );
  let existingUpcoming = sortedExisting;

  // When live match is active, ensure upcoming rows use proper 3-8 hour aligned future slots
  if (!liveMatch || liveMatch.status === "LIVE") {
    const invalidIds: string[] = [];
    let prevValidMs = now;

    for (const m of sortedExisting) {
      const ts = parseScheduledTimestamp(m.id, m.createdAt);
      const isLegacyFormat = !m.id.startsWith("upcoming-at-");
      const isPastOrTooSoon = ts <= now + 60_000;
      const gap = ts - prevValidMs;
      const isOutsideWindow =
        gap < MIN_SLOT_GAP_MS - SLOT_ALIGN_MS ||
        gap > MAX_SLOT_GAP_MS + SLOT_ALIGN_MS;

      if (isLegacyFormat || isPastOrTooSoon || isOutsideWindow) {
        invalidIds.push(m.id);
      } else {
        prevValidMs = ts;
      }
    }

    if (invalidIds.length > 0) {
      await prisma.match.deleteMany({
        where: { id: { in: invalidIds } },
      });
      existingUpcoming = sortedExisting.filter(
        (m) => !invalidIds.includes(m.id)
      );
    }
  }

  if (existingUpcoming.length >= targetCount) return;

  const usedTitles = new Set<string>([
    ...(liveMatch ? [liveMatch.title] : []),
    ...existingUpcoming.map((m) => m.title),
  ]);

  const baseAnchorMs = liveMatch
    ? Math.max(liveMatch.createdAt.getTime(), now)
    : now;

  let nextSlotMs =
    existingUpcoming.length > 0
      ? Math.max(
          now,
          ...existingUpcoming.map((m) =>
            parseScheduledTimestamp(m.id, m.createdAt)
          )
        ) + getRandomScheduleGapMs()
      : baseAnchorMs + getRandomScheduleGapMs();

  // Align to clean :00 / :30 clock marks
  nextSlotMs = Math.ceil(nextSlotMs / SLOT_ALIGN_MS) * SLOT_ALIGN_MS;

  let needed = targetCount - existingUpcoming.length;
  for (const candidate of UPCOMING_ROTATION) {
    if (needed <= 0) break;
    if (usedTitles.has(candidate.title)) continue;
    usedTitles.add(candidate.title);
    await prisma.match.create({
      data: {
        id: `upcoming-at-${nextSlotMs}-${Math.floor(Math.random() * 10000)}`,
        title: candidate.title,
        teamA: candidate.teamA,
        teamB: candidate.teamB,
        status: "UPCOMING",
        currentInnings: 1,
        maxOvers: 5,
      },
    });
    nextSlotMs += getRandomScheduleGapMs();
    nextSlotMs = Math.ceil(nextSlotMs / SLOT_ALIGN_MS) * SLOT_ALIGN_MS;
    needed -= 1;
  }
}

export async function promoteNextQueuedMatch(matchId: string): Promise<string | null> {
  await prisma.match.update({
    where: { id: matchId },
    data: { status: "COMPLETED" },
  });
  const stepped = await stepMatchSimulation(matchId, Math.random, { bypassWait: true });
  return stepped.newMatchStarted ? "promoted" : null;
}

export async function resetMatchSimulation(matchId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.ball.deleteMany({ where: { matchId } });
    await tx.commentary.deleteMany({ where: { matchId } });
    await tx.inningsSummary.deleteMany({ where: { matchId } });
    await tx.prediction.deleteMany({ where: { matchId } });
    await tx.match.update({
      where: { id: matchId },
      data: {
        status: "LIVE",
        currentInnings: 1,
        targetScore: null,
      },
    });
  });
}

export async function stepMatchSimulation(
  matchId: string,
  rng: () => number = Math.random,
  options?: { bypassWait?: boolean }
): Promise<{
  ball: BallRecord | null;
  inningsCompleted: boolean;
  matchReset: boolean;
  waitingForNextMatch?: boolean;
  newMatchStarted?: boolean;
}> {
  if (matchId === "demo") {
    await ensureDemoMatch();
    await ensureUpcomingQueue(2);
  }

  const result = await prisma.$transaction(async (tx) => {
    let match = await tx.match.findUnique({
      where: { id: matchId },
    });

    if (!match) {
      throw new Error(`Match "${matchId}" not found`);
    }

    // Wait window between completed match and promoting the next Upcoming Match
    let matchReset = false;
    let newMatchTitle: string | null = null;

    if (match.status === "COMPLETED") {
      // Find next upcoming match and enforce its scheduled start time
      const upcomingList = await tx.match.findMany({
        where: { status: "UPCOMING" },
        orderBy: { createdAt: "asc" },
      });
      const sortedUpcoming = [...upcomingList].sort(
        (a, b) =>
          parseScheduledTimestamp(a.id, a.createdAt) -
          parseScheduledTimestamp(b.id, b.createdAt)
      );
      const nextUpcoming = sortedUpcoming[0] ?? null;

      const nowMs = Date.now();
      const elapsedSinceEnd = nowMs - match.updatedAt.getTime();

      if (!options?.bypassWait && elapsedSinceEnd < MATCH_WAIT_WINDOW_MS) {
        return {
          waiting: true as const,
          matchTitle: match.title,
        };
      }

      // 1. Archive finished match as a real COMPLETED match in DB
      const existingBallsAll = await tx.ball.findMany({
        where: { matchId },
        orderBy: { seq: "asc" },
      });

      if (existingBallsAll.length > 0) {
        const archivedId = `match-${Date.now()}`;
        const existingCommentaries = await tx.commentary.findMany({
          where: { matchId },
        });
        const existingSummaries = await tx.inningsSummary.findMany({
          where: { matchId },
        });

        await tx.match.create({
          data: {
            id: archivedId,
            title: match.title,
            teamA: match.teamA,
            teamB: match.teamB,
            status: "COMPLETED",
            currentInnings: match.currentInnings,
            maxOvers: match.maxOvers,
            targetScore: match.targetScore,
            lastSeq: match.lastSeq,
          },
        });

        for (const b of existingBallsAll) {
          await tx.ball.create({
            data: {
              matchId: archivedId,
              seq: b.seq,
              innings: b.innings,
              overNumber: b.overNumber,
              ballNumber: b.ballNumber,
              runs: b.runs,
              batsmanRuns: b.batsmanRuns,
              extras: b.extras,
              extraType: b.extraType,
              isLegal: b.isLegal,
              isWicket: b.isWicket,
              wicketType: b.wicketType,
              batsman: b.batsman,
              bowler: b.bowler,
            },
          });
        }

        for (const c of existingCommentaries) {
          await tx.commentary.create({
            data: {
              matchId: archivedId,
              ballSeq: c.ballSeq,
              text: c.text,
            },
          });
        }

        for (const s of existingSummaries) {
          await tx.inningsSummary.create({
            data: {
              matchId: archivedId,
              innings: s.innings,
              summary: s.summary,
              highlights: serializeHighlightsForDb(
                Array.isArray(s.highlights)
                  ? s.highlights.map(String)
                  : []
              ) as unknown as string[],
            },
          });
        }
      }

      // 2. Promote the scheduled UPCOMING match into live demo match
      await tx.ball.deleteMany({ where: { matchId } });
      await tx.commentary.deleteMany({ where: { matchId } });
      await tx.inningsSummary.deleteMany({ where: { matchId } });
      await tx.prediction.deleteMany({ where: { matchId } });

      if (nextUpcoming) {
        await tx.match.delete({ where: { id: nextUpcoming.id } });
        match = await tx.match.update({
          where: { id: matchId },
          data: {
            title: nextUpcoming.title,
            teamA: nextUpcoming.teamA,
            teamB: nextUpcoming.teamB,
            status: "LIVE",
            currentInnings: 1,
            targetScore: null,
          },
        });
        newMatchTitle = nextUpcoming.title;
      } else {
        match = await tx.match.update({
          where: { id: matchId },
          data: {
            status: "LIVE",
            currentInnings: 1,
            targetScore: null,
          },
        });
      }
      matchReset = true;
    }

    const existingBalls = await tx.ball.findMany({
      where: { matchId, innings: match.currentInnings },
      orderBy: { seq: "asc" },
    });

    const maxAgg = await tx.ball.aggregate({
      where: { matchId },
      _max: { seq: true },
    });

    const currentMaxSeq = Math.max(match.lastSeq, maxAgg._max.seq ?? 0);
    const nextSeq = currentMaxSeq + 1;

    const legalBallsSoFar = existingBalls.filter((b) => b.isLegal).length;
    const wicketsSoFar = existingBalls.filter((b) => b.isWicket).length;
    const runsSoFar = existingBalls.reduce((sum, b) => sum + b.runs, 0);

    const overNumber = Math.floor(legalBallsSoFar / 6) + 1;
    const outcome = pickWeightedOutcome(rng);
    const ballNumber = (legalBallsSoFar % 6) + 1;

    const { batsman, bowler } = selectActivePlayers(
      match.teamA,
      match.teamB,
      match.currentInnings,
      wicketsSoFar,
      overNumber
    );

    const createdBall = await tx.ball.create({
      data: {
        matchId,
        seq: nextSeq,
        innings: match.currentInnings,
        overNumber,
        ballNumber,
        runs: outcome.runs,
        batsmanRuns: outcome.batsmanRuns,
        extras: outcome.extras,
        extraType: outcome.extraType,
        isLegal: outcome.isLegal,
        isWicket: outcome.isWicket,
        wicketType: outcome.wicketType,
        batsman,
        bowler,
      },
    });

    const newLegalBalls = legalBallsSoFar + (outcome.isLegal ? 1 : 0);
    const newWickets = wicketsSoFar + (outcome.isWicket ? 1 : 0);
    const newTotalRuns = runsSoFar + outcome.runs;

    const maxLegalBalls = match.maxOvers * 6;
    const inningsEnded =
      newWickets >= 10 ||
      newLegalBalls >= maxLegalBalls ||
      (match.currentInnings === 2 &&
        match.targetScore !== null &&
        newTotalRuns >= match.targetScore);

    let nextInnings = match.currentInnings;
    let nextStatus = match.status;
    let nextTarget = match.targetScore;

    if (inningsEnded) {
      if (match.currentInnings === 1) {
        nextInnings = 2;
        nextTarget = newTotalRuns + 1;
      } else {
        nextStatus = "COMPLETED";
      }
    }

    await tx.match.update({
      where: { id: matchId },
      data: {
        lastSeq: nextSeq,
        currentInnings: nextInnings,
        status: nextStatus,
        targetScore: nextTarget,
      },
    });

    const allBallsInInnings = [
      ...existingBalls.map((b) => serializeBall(b)),
      serializeBall(createdBall),
    ];

    const battingTeam = match.currentInnings === 1 ? match.teamA : match.teamB;
    const bowlingTeam = match.currentInnings === 1 ? match.teamB : match.teamA;
    const scoreboard = calculateInningsScoreboard(
      allBallsInInnings,
      match.currentInnings,
      battingTeam,
      bowlingTeam
    );

    const completedOverNumber = isOverCompleted(
      allBallsInInnings,
      match.currentInnings,
      overNumber
    )
      ? overNumber
      : null;

    return {
      waiting: false as const,
      ball: serializeBall(createdBall),
      scoreboard,
      completedOverNumber,
      inningsEnded,
      endedInningsNumber: match.currentInnings,
      teamA: match.teamA,
      teamB: match.teamB,
      allBallsInInnings,
      matchReset,
      newMatchTitle,
    };
  });

  if (result.waiting) {
    return {
      ball: null,
      inningsCompleted: false,
      matchReset: false,
      waitingForNextMatch: true,
    };
  }

  // Ensure upcoming queue stays topped up and prune older completed matches
  if (matchId === "demo" && result.matchReset) {
    await Promise.all([
      ensureUpcomingQueue(2),
      pruneOldCompletedMatches(MAX_STORED_COMPLETED_MATCHES),
    ]);
    if (result.newMatchTitle) {
      await publishMatchEvent(matchId, {
        type: "match_transition",
        matchId,
        title: result.newMatchTitle,
      });
    }
  }

  // 1. Broadcast committed ball immediately (< 1s target)
  await publishMatchEvent(matchId, {
    type: "ball",
    seq: result.ball.seq,
    ball: result.ball,
  });

  // 2. Score completed over predictions if over just finished
  if (result.completedOverNumber !== null) {
    const scored = await scoreCompletedOver(
      matchId,
      result.ball.innings,
      result.completedOverNumber
    );
    if (scored && scored.scored) {
      await publishMatchEvent(matchId, {
        type: "prediction_scored",
        matchId,
        innings: result.ball.innings,
        overNumber: result.completedOverNumber,
        actualRuns: scored.actualRuns,
        actualBucket: scored.actualBucket,
      });
    }
  }

  // 3. Enqueue non-blocking asynchronous AI commentary
  enqueueBallCommentary(result.ball, {
    battingTeam: result.scoreboard.battingTeam,
    bowlingTeam: result.scoreboard.bowlingTeam,
    totalRuns: result.scoreboard.totalRuns,
    wickets: result.scoreboard.wickets,
    overs: result.scoreboard.overs,
  });

  // 4. Generate innings summary asynchronously when innings ends
  if (result.inningsEnded) {
    void generateAndStoreInningsSummary(
      matchId,
      { teamA: result.teamA, teamB: result.teamB },
      result.endedInningsNumber,
      result.allBallsInInnings
    );
  }

  return {
    ball: result.ball,
    inningsCompleted: result.inningsEnded,
    matchReset: result.matchReset,
    newMatchStarted: Boolean(result.newMatchTitle),
  };
}

async function generateAndStoreInningsSummary(
  matchId: string,
  teams: { teamA: string; teamB: string },
  innings: number,
  balls: BallRecord[]
): Promise<void> {
  try {
    const existing = await prisma.inningsSummary.findUnique({
      where: { matchId_innings: { matchId, innings } },
    });
    if (existing) return;

    const generated = await generateInningsSummaryContent(teams, innings, balls);
    const saved = await prisma.inningsSummary.upsert({
      where: { matchId_innings: { matchId, innings } },
      update: {},
      create: {
        matchId,
        innings,
        summary: generated.summary,
        highlights: serializeHighlightsForDb(generated.highlights) as unknown as string[],
      },
    });

    await publishMatchEvent(matchId, {
      type: "innings_summary",
      matchId,
      summary: {
        innings: saved.innings,
        summary: saved.summary,
        highlights: generated.highlights,
        createdAt: saved.createdAt.toISOString(),
      },
    });
  } catch (err) {
    console.error("[InningsSummary] Failed:", err instanceof Error ? err.message : err);
  }
}

export async function pruneOldCompletedMatches(
  keepCount = MAX_STORED_COMPLETED_MATCHES
): Promise<number> {
  const completed = await prisma.match.findMany({
    where: { status: "COMPLETED", id: { not: "demo" } },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });

  if (completed.length <= keepCount) return 0;

  const staleIds = completed.slice(keepCount).map((m) => m.id);
  const deleted = await prisma.match.deleteMany({
    where: { id: { in: staleIds } },
  });
  return deleted.count;
}
