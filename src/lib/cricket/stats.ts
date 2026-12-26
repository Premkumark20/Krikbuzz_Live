import {
  calculateInningsScoreboard,
  formatBallChip,
} from "@/lib/cricket/engine";
import { BallRecord, BatterStats, BowlerStats, MatchSummaryDTO } from "@/types/cricket";

export interface MatchFactSheet {
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  status: string;
  currentInnings: number;
  maxOvers: number;
  targetScore: number | null;
  totalBallsRecorded: number;
  innings1: ReturnType<typeof calculateInningsScoreboard>;
  innings2: ReturnType<typeof calculateInningsScoreboard> | null;
  active: ReturnType<typeof calculateInningsScoreboard>;
  topScorer: BatterStats | null;
  mostSixesBatter: BatterStats | null;
  topBowler: BowlerStats | null;
  lastCompletedOver: {
    innings: number;
    overNumber: number;
    runs: number;
    wickets: number;
    deliveries: string[];
  } | null;
  lastBall: BallRecord | null;
}

export function buildMatchFactSheet(
  summary: MatchSummaryDTO,
  balls: BallRecord[]
): MatchFactSheet {
  const allBatters = [
    ...summary.innings1.batters,
    ...(summary.innings2?.batters ?? []),
  ];
  const allBowlers = [
    ...summary.innings1.bowlers,
    ...(summary.innings2?.bowlers ?? []),
  ];

  const topScorer =
    allBatters.length > 0
      ? [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0]!
      : null;

  const battersWithSixes = allBatters.filter((b) => b.sixes > 0);
  const mostSixesBatter =
    battersWithSixes.length > 0
      ? [...battersWithSixes].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0]!
      : null;

  const topBowler =
    allBowlers.length > 0
      ? [...allBowlers].sort(
          (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
        )[0]!
      : null;

  const sortedBalls = [...balls].sort((a, b) => a.seq - b.seq);
  const lastBall = sortedBalls.length > 0 ? sortedBalls[sortedBalls.length - 1]! : null;

  let lastCompletedOver: MatchFactSheet["lastCompletedOver"] = null;
  if (lastBall) {
    const activeBalls = sortedBalls.filter(
      (b) => b.innings === summary.activeScoreboard.innings
    );
    const activeOver =
      summary.activeScoreboard.completedOvers > 0
        ? summary.activeScoreboard.completedOvers
        : lastBall.overNumber;
    const overBalls = activeBalls.filter((b) => b.overNumber === activeOver);
    if (overBalls.length > 0) {
      lastCompletedOver = {
        innings: summary.activeScoreboard.innings,
        overNumber: activeOver,
        runs: overBalls.reduce((sum, b) => sum + b.runs, 0),
        wickets: overBalls.filter((b) => b.isWicket).length,
        deliveries: overBalls.map((b) => formatBallChip(b)),
      };
    }
  }

  return {
    matchId: summary.id,
    title: summary.title,
    teamA: summary.teamA,
    teamB: summary.teamB,
    status: summary.status,
    currentInnings: summary.currentInnings,
    maxOvers: summary.maxOvers,
    targetScore: summary.targetScore,
    totalBallsRecorded: balls.length,
    innings1: summary.innings1,
    innings2: summary.innings2,
    active: summary.activeScoreboard,
    topScorer,
    mostSixesBatter,
    topBowler,
    lastCompletedOver,
    lastBall,
  };
}
