import { describe, expect, it } from "vitest";
import {
  applyBallToMatchSummary,
  buildMatchSummary,
  calculateInningsScoreboard,
  calculateRunRate,
  formatBallChip,
  formatOvers,
  getBucketForRuns,
  isOverCompleted,
  isOverLocked,
  scorePredictionBucket,
} from "@/lib/cricket/engine";
import { BallRecord } from "@/types/cricket";

function makeBall(overrides: Partial<BallRecord> = {}): BallRecord {
  return {
    id: `b-${overrides.seq ?? 1}`,
    matchId: "demo",
    seq: 1,
    innings: 1,
    overNumber: 1,
    ballNumber: 1,
    runs: 1,
    batsmanRuns: 1,
    extras: 0,
    extraType: "NONE",
    isLegal: true,
    isWicket: false,
    wicketType: null,
    batsman: "R. Sharma",
    bowler: "M. Starc",
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("Cricket Scoring Engine", () => {
  it("formats overs and run rate safely including zero legal balls", () => {
    expect(formatOvers(0)).toBe("0.0");
    expect(formatOvers(5)).toBe("0.5");
    expect(formatOvers(6)).toBe("1.0");
    expect(formatOvers(14)).toBe("2.2");

    expect(calculateRunRate(10, 0)).toBe(0);
    expect(calculateRunRate(36, 18)).toBe(12);
    expect(calculateRunRate(15, 10)).toBe(9);
  });

  it("handles wides, no-balls, boundaries, sixes, and wickets without over-counting legal balls", () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, ballNumber: 1, runs: 4, batsmanRuns: 4 }),
      makeBall({
        seq: 2,
        ballNumber: 2,
        runs: 1,
        batsmanRuns: 0,
        extras: 1,
        extraType: "WIDE",
        isLegal: false,
      }),
      makeBall({
        seq: 3,
        ballNumber: 2,
        runs: 5,
        batsmanRuns: 4,
        extras: 1,
        extraType: "NO_BALL",
        isLegal: false,
      }),
      makeBall({ seq: 4, ballNumber: 2, runs: 6, batsmanRuns: 6 }),
      makeBall({
        seq: 5,
        ballNumber: 3,
        runs: 0,
        batsmanRuns: 0,
        isWicket: true,
        wicketType: "BOWLED",
      }),
      makeBall({ seq: 6, ballNumber: 4, runs: 1, batsmanRuns: 1 }),
      makeBall({ seq: 7, ballNumber: 5, runs: 0, batsmanRuns: 0 }),
      makeBall({ seq: 8, ballNumber: 6, runs: 2, batsmanRuns: 2 }),
    ];

    const sb = calculateInningsScoreboard(balls, 1, "India", "Australia");
    expect(sb.totalRuns).toBe(19);
    expect(sb.wickets).toBe(1);
    expect(sb.legalBalls).toBe(6);
    expect(sb.overs).toBe("1.0");
    expect(sb.runRate).toBe(19);
    expect(sb.extras.total).toBe(2);
    expect(sb.extras.wides).toBe(1);
    expect(sb.extras.noBalls).toBe(1);
    expect(sb.completedOvers).toBe(1);
    expect(sb.currentOver).toBe(2);

    expect(sb.batters[0]).toMatchObject({
      name: "R. Sharma",
      runs: 17,
      balls: 7, // wide does not count as batter ball faced
      fours: 2,
      sixes: 1,
      isOut: true,
    });

    expect(sb.bowlers[0]).toMatchObject({
      name: "M. Starc",
      legalBalls: 6,
      overs: "1.0",
      runsConceded: 19,
      wickets: 1,
    });

    expect(formatBallChip(balls[1]!)).toBe("wd");
    expect(formatBallChip(balls[2]!)).toBe("5nb");
    expect(formatBallChip(balls[4]!)).toBe("W");
  });

  it("tracks innings 1 and innings 2 progression accurately", () => {
    const balls = [
      makeBall({ seq: 1, innings: 1, overNumber: 1, runs: 6, batsmanRuns: 6 }),
      makeBall({ seq: 2, innings: 2, overNumber: 1, runs: 4, batsmanRuns: 4, batsman: "T. Head", bowler: "J. Bumrah" }),
    ];

    const summary = buildMatchSummary(
      {
        id: "demo",
        title: "IND vs AUS",
        teamA: "India",
        teamB: "Australia",
        status: "LIVE",
        currentInnings: 2,
        maxOvers: 20,
        targetScore: 7,
      },
      balls
    );

    expect(summary.latestSeq).toBe(2);
    expect(summary.innings1.totalRuns).toBe(6);
    expect(summary.innings2?.totalRuns).toBe(4);
    expect(summary.activeScoreboard.battingTeam).toBe("Australia");
  });

  it("scores prediction buckets and enforces over lock & completion", () => {
    expect(getBucketForRuns(0)).toBe("0-5");
    expect(getBucketForRuns(5)).toBe("0-5");
    expect(getBucketForRuns(6)).toBe("6-10");
    expect(getBucketForRuns(10)).toBe("6-10");
    expect(getBucketForRuns(11)).toBe("11+");

    expect(scorePredictionBucket("6-10", "6-10")).toBe(10);
    expect(scorePredictionBucket("0-5", "6-10")).toBe(3);
    expect(scorePredictionBucket("11+", "6-10")).toBe(3);
    expect(scorePredictionBucket("0-5", "11+")).toBe(0);
    expect(scorePredictionBucket("11+", "0-5")).toBe(0);

    const ballsOver1 = Array.from({ length: 6 }, (_, i) =>
      makeBall({ seq: i + 1, innings: 1, overNumber: 1, ballNumber: i + 1 })
    );

    expect(isOverCompleted(ballsOver1, 1, 1)).toBe(true);
    expect(isOverLocked(ballsOver1, 1, 1, 1)).toBe(true);
    expect(isOverLocked(ballsOver1, 1, 1, 2)).toBe(false);
    expect(isOverLocked(ballsOver1, 2, 1, 2)).toBe(true);
  });

  it("matches full buildMatchSummary when applying balls incrementally via applyBallToMatchSummary", () => {
    const matchMeta = {
      id: "demo",
      title: "IND vs AUS",
      teamA: "India",
      teamB: "Australia",
      status: "LIVE" as const,
      currentInnings: 1,
      maxOvers: 20,
      targetScore: null,
    };

    const seedBalls = [
      makeBall({ seq: 1, runs: 4, batsmanRuns: 4 }),
      makeBall({ seq: 2, runs: 1, batsmanRuns: 0, extras: 1, extraType: "WIDE", isLegal: false }),
    ];

    const extraBalls = [
      makeBall({ seq: 3, ballNumber: 2, runs: 6, batsmanRuns: 6 }),
      makeBall({ seq: 4, innings: 2, overNumber: 1, ballNumber: 1, runs: 2, batsmanRuns: 2, batsman: "T. Head", bowler: "J. Bumrah" }),
    ];

    let incremental = buildMatchSummary(matchMeta, seedBalls);
    for (const b of extraBalls) {
      incremental = applyBallToMatchSummary(incremental, b);
    }

    const expected = buildMatchSummary(
      { ...matchMeta, currentInnings: 2, targetScore: 12 },
      [...seedBalls, ...extraBalls]
    );

    expect(incremental).toEqual(expected);
  });
});
