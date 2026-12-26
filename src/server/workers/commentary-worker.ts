import { prisma } from "@/lib/db/prisma";
import {
  CommentaryContext,
  generateGroundedCommentary,
} from "@/lib/ai/commentary";
import { publishMatchEvent } from "@/server/services/realtime-bridge";
import { BallRecord } from "@/types/cricket";

const inFlightBalls = new Set<string>();

export function enqueueBallCommentary(
  ball: BallRecord,
  context: CommentaryContext
): void {
  const key = `${ball.matchId}:${ball.seq}`;
  if (inFlightBalls.has(key)) return;
  inFlightBalls.add(key);

  void processBallCommentary(ball, context).finally(() => {
    inFlightBalls.delete(key);
  });
}

async function processBallCommentary(
  ball: BallRecord,
  context: CommentaryContext
): Promise<void> {
  try {
    const existing = await prisma.commentary.findUnique({
      where: {
        matchId_ballSeq: {
          matchId: ball.matchId,
          ballSeq: ball.seq,
        },
      },
    });
    if (existing) return;

    const generated = await generateGroundedCommentary(ball, context);

    const saved = await prisma.commentary.upsert({
      where: {
        matchId_ballSeq: {
          matchId: ball.matchId,
          ballSeq: ball.seq,
        },
      },
      update: {},
      create: {
        matchId: ball.matchId,
        ballSeq: ball.seq,
        text: generated.text,
      },
    });

    await publishMatchEvent(ball.matchId, {
      type: "commentary",
      matchId: ball.matchId,
      ballSeq: ball.seq,
      text: saved.text,
    });
  } catch (err) {
    // Never propagate commentary errors into the live ball feed
    console.error(
      `[CommentaryWorker] Error for ${ball.matchId}#${ball.seq}:`,
      err instanceof Error ? err.message : err
    );
  }
}
