import { prisma } from "@/lib/db/prisma";
import { isUniqueConstraintError } from "@/lib/db/adapter";
import {
  getBucketForRuns,
  isOverCompleted,
  isOverLocked,
  scorePredictionBucket,
} from "@/lib/cricket/engine";
import { serializeBall } from "@/lib/db/serializers";
import {
  LeaderboardEntry,
  PredictionBucket,
  PredictionDTO,
} from "@/types/cricket";

export class PredictionError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
  }
}

export async function submitPrediction(input: {
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
}): Promise<PredictionDTO> {
  return prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({
      where: { id: input.matchId },
    });

    if (!match) {
      throw new PredictionError("Match not found", 404);
    }

    if (input.over > match.maxOvers) {
      throw new PredictionError(
        `Over must be between 1 and ${match.maxOvers}`,
        400
      );
    }

    const balls = await tx.ball.findMany({
      where: {
        matchId: input.matchId,
        innings: input.innings,
      },
      orderBy: { seq: "asc" },
    });

    const serialized = balls.map((b) => serializeBall(b));
    if (
      isOverLocked(
        serialized,
        match.currentInnings,
        input.innings,
        input.over
      )
    ) {
      throw new PredictionError(
        `Predictions are locked because over ${input.over} has already started`,
        409
      );
    }

    try {
      const created = await tx.prediction.create({
        data: {
          userId: input.userId,
          matchId: input.matchId,
          innings: input.innings,
          overNumber: input.over,
          bucket: input.bucket,
        },
      });

      return {
        id: created.id,
        matchId: created.matchId,
        innings: created.innings,
        overNumber: created.overNumber,
        bucket: created.bucket as PredictionBucket,
        points: created.points,
        isScored: created.isScored,
        status: "open",
        createdAt: created.createdAt.toISOString(),
      };
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new PredictionError(
          "You have already submitted a prediction for this over",
          409
        );
      }
      throw err;
    }
  });
}

export async function scoreCompletedOver(
  matchId: string,
  innings: number,
  overNumber: number
): Promise<{
  scored: boolean;
  actualRuns: number;
  actualBucket: PredictionBucket;
  count: number;
} | null> {
  return prisma.$transaction(async (tx) => {
    const balls = await tx.ball.findMany({
      where: { matchId, innings },
      orderBy: { seq: "asc" },
    });

    const serialized = balls.map((b) => serializeBall(b));
    if (!isOverCompleted(serialized, innings, overNumber)) {
      return null;
    }

    const overBalls = serialized.filter((b) => b.overNumber === overNumber);
    const actualRuns = overBalls.reduce((sum, b) => sum + b.runs, 0);
    const actualBucket = getBucketForRuns(actualRuns);

    const pending = await tx.prediction.findMany({
      where: {
        matchId,
        innings,
        overNumber,
        isScored: false,
      },
    });

    for (const pred of pending) {
      const pts = scorePredictionBucket(
        pred.bucket as PredictionBucket,
        actualBucket
      );
      await tx.prediction.update({
        where: { id: pred.id },
        data: {
          points: pts,
          isScored: true,
        },
      });
    }

    return {
      scored: true,
      actualRuns,
      actualBucket,
      count: pending.length,
    };
  });
}

export async function getUserPredictions(
  matchId: string,
  userId: string
): Promise<PredictionDTO[]> {
  const [match, balls, predictions] = await Promise.all([
    prisma.match.findUnique({ where: { id: matchId } }),
    prisma.ball.findMany({
      where: { matchId },
      select: { innings: true, overNumber: true, isLegal: true },
    }),
    prisma.prediction.findMany({
      where: { matchId, userId },
      orderBy: [{ innings: "asc" }, { overNumber: "asc" }],
    }),
  ]);

  if (!match) return [];

  return predictions.map((p) => {
    let status: "open" | "locked" | "scored" = "open";
    if (p.isScored) {
      status = "scored";
    } else if (
      isOverLocked(balls, match.currentInnings, p.innings, p.overNumber)
    ) {
      status = "locked";
    }

    return {
      id: p.id,
      matchId: p.matchId,
      innings: p.innings,
      overNumber: p.overNumber,
      bucket: p.bucket as PredictionBucket,
      points: p.points,
      isScored: p.isScored,
      status,
      createdAt: p.createdAt.toISOString(),
    };
  });
}

export async function getMatchLeaderboard(
  matchId: string
): Promise<LeaderboardEntry[]> {
  const predictions = await prisma.prediction.findMany({
    where: { matchId },
    include: {
      user: { select: { id: true, name: true } },
    },
  });

  const statsMap = new Map<
    string,
    {
      name: string;
      totalPoints: number;
      exactPredictions: number;
      adjacentPredictions: number;
      totalPredictions: number;
    }
  >();

  for (const pred of predictions) {
    const entry = statsMap.get(pred.userId) ?? {
      name: pred.user.name,
      totalPoints: 0,
      exactPredictions: 0,
      adjacentPredictions: 0,
      totalPredictions: 0,
    };

    entry.totalPredictions += 1;
    if (pred.isScored && pred.points !== null) {
      entry.totalPoints += pred.points;
      if (pred.points === 10) entry.exactPredictions += 1;
      else if (pred.points === 3) entry.adjacentPredictions += 1;
    }

    statsMap.set(pred.userId, entry);
  }

  const sorted = Array.from(statsMap.entries())
    .map(([userId, data]) => ({
      userId,
      name: data.name,
      totalPoints: data.totalPoints,
      exactPredictions: data.exactPredictions,
      adjacentPredictions: data.adjacentPredictions,
      correctPredictions: data.exactPredictions,
      totalPredictions: data.totalPredictions,
    }))
    .sort(
      (a, b) =>
        b.totalPoints - a.totalPoints ||
        b.exactPredictions - a.exactPredictions ||
        a.totalPredictions - b.totalPredictions ||
        a.name.localeCompare(b.name)
    );

  return sorted.map((entry, idx) => ({
    rank: idx + 1,
    ...entry,
  }));
}
