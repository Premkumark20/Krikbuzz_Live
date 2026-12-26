import {
  BallRecord,
  BatterStats,
  BowlerStats,
  InningsScoreboard,
  MatchStatusType,
  MatchSummaryDTO,
  PREDICTION_BUCKETS,
  PredictionBucket,
} from "@/types/cricket";

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const remainder = safeBalls % 6;
  return `${completedOvers}.${remainder}`;
}

export function calculateRunRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  const overs = legalBalls / 6;
  return Number((totalRuns / overs).toFixed(2));
}

export function formatBallChip(ball: Pick<BallRecord, "runs" | "isWicket" | "extraType">): string {
  if (ball.isWicket) {
    return ball.runs > 0 ? `W+${ball.runs}` : "W";
  }
  if (ball.extraType === "WIDE") {
    return ball.runs > 1 ? `${ball.runs}wd` : "wd";
  }
  if (ball.extraType === "NO_BALL") {
    return ball.runs > 1 ? `${ball.runs}nb` : "nb";
  }
  if (ball.extraType === "BYE") {
    return `${ball.runs}b`;
  }
  if (ball.extraType === "LEG_BYE") {
    return `${ball.runs}lb`;
  }
  return String(ball.runs);
}

export function calculateInningsScoreboard(
  balls: BallRecord[],
  innings: number,
  battingTeam: string,
  bowlingTeam: string
): InningsScoreboard {
  const inningsBalls = balls
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let wides = 0;
  let noBalls = 0;
  let byes = 0;
  let legByes = 0;

  const batterMap = new Map<
    string,
    {
      runs: number;
      balls: number;
      fours: number;
      sixes: number;
      isOut: boolean;
      wicketType: string | null;
    }
  >();

  const bowlerMap = new Map<
    string,
    {
      legalBalls: number;
      runsConceded: number;
      wickets: number;
    }
  >();

  for (const ball of inningsBalls) {
    totalRuns += ball.runs;
    if (ball.isLegal) {
      legalBalls += 1;
    }
    if (ball.isWicket) {
      wickets += 1;
    }

    if (ball.extraType === "WIDE") wides += ball.extras;
    if (ball.extraType === "NO_BALL") noBalls += ball.extras;
    if (ball.extraType === "BYE") byes += ball.extras;
    if (ball.extraType === "LEG_BYE") legByes += ball.extras;

    // Batter accounting
    const batter = batterMap.get(ball.batsman) ?? {
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      wicketType: null,
    };
    batter.runs += ball.batsmanRuns;
    if (ball.extraType !== "WIDE") {
      batter.balls += 1;
    }
    if (ball.batsmanRuns === 4) batter.fours += 1;
    if (ball.batsmanRuns === 6) batter.sixes += 1;
    if (ball.isWicket) {
      batter.isOut = true;
      batter.wicketType = ball.wicketType || "OUT";
    }
    batterMap.set(ball.batsman, batter);

    // Bowler accounting
    const bowler = bowlerMap.get(ball.bowler) ?? {
      legalBalls: 0,
      runsConceded: 0,
      wickets: 0,
    };
    if (ball.isLegal) {
      bowler.legalBalls += 1;
    }
    if (ball.extraType !== "BYE" && ball.extraType !== "LEG_BYE") {
      bowler.runsConceded += ball.runs;
    }
    if (ball.isWicket && ball.wicketType !== "RUN_OUT") {
      bowler.wickets += 1;
    }
    bowlerMap.set(ball.bowler, bowler);
  }

  const batters: BatterStats[] = Array.from(batterMap.entries()).map(([name, b]) => ({
    name,
    runs: b.runs,
    balls: b.balls,
    fours: b.fours,
    sixes: b.sixes,
    strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0,
    isOut: b.isOut,
    wicketType: b.wicketType,
  }));

  const bowlers: BowlerStats[] = Array.from(bowlerMap.entries()).map(([name, bw]) => ({
    name,
    legalBalls: bw.legalBalls,
    overs: formatOvers(bw.legalBalls),
    runsConceded: bw.runsConceded,
    wickets: bw.wickets,
    economy:
      bw.legalBalls > 0
        ? Number((bw.runsConceded / (bw.legalBalls / 6)).toFixed(2))
        : 0,
  }));

  const recentBalls = inningsBalls.slice(-12).map((b) => ({
    seq: b.seq,
    label: formatBallChip(b),
    isWicket: b.isWicket,
    isBoundary: b.batsmanRuns === 4 || b.batsmanRuns === 6,
    isExtra: b.extraType !== "NONE",
  }));

  const completedOvers = Math.floor(legalBalls / 6);

  return {
    innings,
    battingTeam,
    bowlingTeam,
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    currentOver: completedOvers + 1,
    completedOvers,
    extras: {
      total: wides + noBalls + byes + legByes,
      wides,
      noBalls,
      byes,
      legByes,
    },
    batters,
    bowlers,
    recentBalls,
  };
}

export function buildMatchSummary(
  match: {
    id: string;
    title: string;
    teamA: string;
    teamB: string;
    status: MatchStatusType;
    currentInnings: number;
    maxOvers: number;
    targetScore: number | null;
  },
  balls: BallRecord[]
): MatchSummaryDTO {
  const innings1 = calculateInningsScoreboard(balls, 1, match.teamA, match.teamB);
  const hasInnings2 =
    match.currentInnings >= 2 || balls.some((b) => b.innings === 2);
  const innings2 = hasInnings2
    ? calculateInningsScoreboard(balls, 2, match.teamB, match.teamA)
    : null;
  const activeScoreboard =
    match.currentInnings === 2 && innings2 ? innings2 : innings1;
  const latestSeq = balls.length > 0 ? Math.max(...balls.map((b) => b.seq)) : 0;

  return {
    ...match,
    latestSeq,
    innings1,
    innings2,
    activeScoreboard,
  };
}

function applyBallToInningsScoreboard(
  board: InningsScoreboard,
  ball: BallRecord
): InningsScoreboard {
  const totalRuns = board.totalRuns + ball.runs;
  const legalBalls = board.legalBalls + (ball.isLegal ? 1 : 0);
  const wickets = board.wickets + (ball.isWicket ? 1 : 0);

  const extras = {
    total: board.extras.total + ball.extras,
    wides: board.extras.wides + (ball.extraType === "WIDE" ? ball.extras : 0),
    noBalls: board.extras.noBalls + (ball.extraType === "NO_BALL" ? ball.extras : 0),
    byes: board.extras.byes + (ball.extraType === "BYE" ? ball.extras : 0),
    legByes: board.extras.legByes + (ball.extraType === "LEG_BYE" ? ball.extras : 0),
  };

  const batters = board.batters.map((b) => ({ ...b }));
  const existingBatter = batters.find((b) => b.name === ball.batsman);
  if (existingBatter) {
    existingBatter.runs += ball.batsmanRuns;
    if (ball.extraType !== "WIDE") existingBatter.balls += 1;
    if (ball.batsmanRuns === 4) existingBatter.fours += 1;
    if (ball.batsmanRuns === 6) existingBatter.sixes += 1;
    if (ball.isWicket) {
      existingBatter.isOut = true;
      existingBatter.wicketType = ball.wicketType || "OUT";
    }
    existingBatter.strikeRate =
      existingBatter.balls > 0
        ? Number(((existingBatter.runs / existingBatter.balls) * 100).toFixed(1))
        : 0;
  } else {
    const ballsFaced = ball.extraType !== "WIDE" ? 1 : 0;
    batters.push({
      name: ball.batsman,
      runs: ball.batsmanRuns,
      balls: ballsFaced,
      fours: ball.batsmanRuns === 4 ? 1 : 0,
      sixes: ball.batsmanRuns === 6 ? 1 : 0,
      strikeRate:
        ballsFaced > 0
          ? Number(((ball.batsmanRuns / ballsFaced) * 100).toFixed(1))
          : 0,
      isOut: ball.isWicket,
      wicketType: ball.isWicket ? ball.wicketType || "OUT" : null,
    });
  }

  const bowlers = board.bowlers.map((bw) => ({ ...bw }));
  const existingBowler = bowlers.find((bw) => bw.name === ball.bowler);
  const runsForBowler =
    ball.extraType !== "BYE" && ball.extraType !== "LEG_BYE" ? ball.runs : 0;
  const wicketForBowler =
    ball.isWicket && ball.wicketType !== "RUN_OUT" ? 1 : 0;

  if (existingBowler) {
    if (ball.isLegal) existingBowler.legalBalls += 1;
    existingBowler.runsConceded += runsForBowler;
    existingBowler.wickets += wicketForBowler;
    existingBowler.overs = formatOvers(existingBowler.legalBalls);
    existingBowler.economy =
      existingBowler.legalBalls > 0
        ? Number(
            (existingBowler.runsConceded / (existingBowler.legalBalls / 6)).toFixed(2)
          )
        : 0;
  } else {
    const bwLegal = ball.isLegal ? 1 : 0;
    bowlers.push({
      name: ball.bowler,
      legalBalls: bwLegal,
      overs: formatOvers(bwLegal),
      runsConceded: runsForBowler,
      wickets: wicketForBowler,
      economy:
        bwLegal > 0 ? Number((runsForBowler / (bwLegal / 6)).toFixed(2)) : 0,
    });
  }

  const recentBalls = [
    ...board.recentBalls,
    {
      seq: ball.seq,
      label: formatBallChip(ball),
      isWicket: ball.isWicket,
      isBoundary: ball.batsmanRuns === 4 || ball.batsmanRuns === 6,
      isExtra: ball.extraType !== "NONE",
    },
  ].slice(-12);

  const completedOvers = Math.floor(legalBalls / 6);

  return {
    ...board,
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    currentOver: completedOvers + 1,
    completedOvers,
    extras,
    batters,
    bowlers,
    recentBalls,
  };
}

export function applyBallToMatchSummary(
  summary: MatchSummaryDTO,
  ball: BallRecord
): MatchSummaryDTO {
  if (ball.seq <= summary.latestSeq) {
    return summary;
  }

  let innings1 = summary.innings1;
  let innings2 = summary.innings2;

  if (ball.innings === 1) {
    innings1 = applyBallToInningsScoreboard(innings1, ball);
  } else {
    const baseInnings2 =
      innings2 ??
      calculateInningsScoreboard([], 2, summary.teamB, summary.teamA);
    innings2 = applyBallToInningsScoreboard(baseInnings2, ball);
  }

  const currentInnings = Math.max(summary.currentInnings, ball.innings);
  const targetScore =
    currentInnings === 2
      ? summary.targetScore ?? innings1.totalRuns + 1
      : summary.targetScore;
  const activeScoreboard =
    currentInnings === 2 && innings2 ? innings2 : innings1;

  return {
    ...summary,
    currentInnings,
    targetScore,
    latestSeq: ball.seq,
    innings1,
    innings2,
    activeScoreboard,
  };
}

export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

export function scorePredictionBucket(
  predicted: PredictionBucket,
  actual: PredictionBucket
): number {
  if (predicted === actual) return 10;
  const idxA = PREDICTION_BUCKETS.indexOf(predicted);
  const idxB = PREDICTION_BUCKETS.indexOf(actual);
  if (Math.abs(idxA - idxB) === 1) return 3;
  return 0;
}

export function isOverLocked(
  balls: Pick<BallRecord, "innings" | "overNumber" | "isLegal">[],
  currentInnings: number,
  targetInnings: number,
  targetOver: number
): boolean {
  if (currentInnings > targetInnings) {
    return true;
  }
  const overStarted = balls.some(
    (b) => b.innings === targetInnings && b.overNumber >= targetOver
  );
  if (overStarted) {
    return true;
  }
  const legalInTargetInnings = balls.filter(
    (b) => b.innings === targetInnings && b.isLegal
  ).length;
  return legalInTargetInnings > (targetOver - 1) * 6;
}

export function isOverCompleted(
  balls: Pick<BallRecord, "innings" | "overNumber" | "isLegal" | "isWicket">[],
  innings: number,
  overNumber: number
): boolean {
  const overBalls = balls.filter(
    (b) => b.innings === innings && b.overNumber === overNumber
  );
  const legalCount = overBalls.filter((b) => b.isLegal).length;
  if (legalCount >= 6) return true;

  // Also completed if innings reached 10 wickets during this over
  const inningsWickets = balls.filter(
    (b) => b.innings === innings && b.isWicket
  ).length;
  return overBalls.length > 0 && inningsWickets >= 10;
}
