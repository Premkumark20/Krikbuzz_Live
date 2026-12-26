import { prisma } from "@/lib/db/prisma";
import { parseHighlightsFromDb } from "@/lib/db/adapter";
import {
  getArchivePreviewDetail,
  listArchivePreviewSummaries,
} from "@/lib/cricket/archive-previews";
import {
  indexCommentaries,
  serializeBall,
  serializeChatMessage,
} from "@/lib/db/serializers";
import { buildMatchSummary } from "@/lib/cricket/engine";
import {
  BallRecord,
  ChatMessageDTO,
  InningsSummaryDTO,
  MatchSummaryDTO,
} from "@/types/cricket";

export const DEMO_MATCH_ID = "demo";

export async function ensureDemoMatch() {
  const { getDatabaseDialect } = await import("@/lib/db/prisma");
  if (getDatabaseDialect() === "sqlite") {
    const { ensureSqliteTablesExist } = await import("@/lib/db/ensure-schema");
    await ensureSqliteTablesExist(
      (sql) => prisma.$executeRawUnsafe(sql),
      "sqlite",
      (sql) => prisma.$queryRawUnsafe(sql)
    );
  }
  return prisma.match.upsert({
    where: { id: DEMO_MATCH_ID },
    update: {},
    create: {
      id: DEMO_MATCH_ID,
      title: "India vs Australia — Krikbuzz T20 Live",
      teamA: "India",
      teamB: "Australia",
      status: "LIVE",
      currentInnings: 1,
      maxOvers: 5,
    },
  });
}

const DEFAULT_SCHEDULE_FALLBACK_MS = 3 * 60 * 60 * 1000;

export function parseScheduledTimestamp(matchId: string, createdAt: Date): number {
  const parts = matchId.split("-");
  if (parts[0] === "upcoming" && parts[1] === "at") {
    const ms = Number(parts[2]);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return createdAt.getTime() + DEFAULT_SCHEDULE_FALLBACK_MS;
}

export async function listMatchesWithScores(): Promise<MatchSummaryDTO[]> {
  await ensureDemoMatch();

  const matches = await prisma.match.findMany({
    orderBy: [{ createdAt: "asc" }],
    include: {
      balls: {
        orderBy: { seq: "asc" },
      },
      commentaries: true,
    },
  });

  const statusOrder: Record<string, number> = {
    LIVE: 0,
    UPCOMING: 1,
    COMPLETED: 2,
  };

  const summaries = matches.map((m) => {
    const commentaryMap = indexCommentaries(m.commentaries);
    const balls = m.balls.map((b) =>
      serializeBall(b, commentaryMap.get(b.seq) ?? null)
    );
    const summary = buildMatchSummary(
      {
        id: m.id,
        title: m.title,
        teamA: m.teamA,
        teamB: m.teamB,
        status: m.status,
        currentInnings: m.currentInnings,
        maxOvers: m.maxOvers,
        targetScore: m.targetScore,
      },
      balls
    );
    if (m.status === "UPCOMING") {
      summary.scheduledAt = new Date(
        parseScheduledTimestamp(m.id, m.createdAt)
      ).toISOString();
    }
    if (m.status === "COMPLETED") {
      summary.completedAt = m.updatedAt.toISOString();
    }
    return summary;
  });

  return summaries.sort((a, b) => {
    if (a.id === DEMO_MATCH_ID) return -1;
    if (b.id === DEMO_MATCH_ID) return 1;
    const statusDiff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
    if (statusDiff !== 0) return statusDiff;
    if (a.status === "UPCOMING" && b.status === "UPCOMING") {
      return (
        new Date(a.scheduledAt || 0).getTime() -
        new Date(b.scheduledAt || 0).getTime()
      );
    }
    return 0;
  });
}

export async function listPreviousMatchesPage(options?: {
  limit?: number;
  offset?: number;
}): Promise<{
  matches: MatchSummaryDTO[];
  total: number;
  hasMore: boolean;
}> {
  const limit = Math.min(Math.max(1, options?.limit ?? 10), 50);
  const offset = Math.max(0, options?.offset ?? 0);

  const dbCompleted = await prisma.match.findMany({
    where: { status: "COMPLETED", id: { not: DEMO_MATCH_ID } },
    orderBy: { updatedAt: "desc" },
    include: {
      balls: { orderBy: { seq: "asc" } },
      commentaries: true,
    },
  });

  const dbSummaries: MatchSummaryDTO[] = dbCompleted.map((m) => {
    const commentaryMap = indexCommentaries(m.commentaries);
    const balls = m.balls.map((b) =>
      serializeBall(b, commentaryMap.get(b.seq) ?? null)
    );
    const summary = buildMatchSummary(
      {
        id: m.id,
        title: m.title,
        teamA: m.teamA,
        teamB: m.teamB,
        status: m.status,
        currentInnings: m.currentInnings,
        maxOvers: m.maxOvers,
        targetScore: m.targetScore,
      },
      balls
    );
    summary.completedAt = m.updatedAt.toISOString();
    return summary;
  });

  // Supplement with archive previews only until 2 real matches complete
  const combined = [...dbSummaries];
  if (combined.length < 2) {
    for (const preview of listArchivePreviewSummaries()) {
      if (combined.length >= 2) break;
      if (!combined.some((m) => m.id === preview.match.id)) {
        combined.push(preview.match);
      }
    }
  }

  return {
    matches: combined.slice(offset, offset + limit),
    total: combined.length,
    hasMore: offset + limit < combined.length,
  };
}

export async function getBallsSince(
  matchId: string,
  sinceSeq = 0
): Promise<BallRecord[] | null> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) return null;

  const [balls, commentaries] = await Promise.all([
    prisma.ball.findMany({
      where: {
        matchId,
        seq: { gt: sinceSeq },
      },
      orderBy: { seq: "asc" },
    }),
    prisma.commentary.findMany({
      where: {
        matchId,
        ballSeq: { gt: sinceSeq },
      },
    }),
  ]);

  const commentaryMap = indexCommentaries(commentaries);
  return balls.map((b) => serializeBall(b, commentaryMap.get(b.seq) ?? null));
}

export async function getBallsBefore(
  matchId: string,
  beforeSeq: number,
  limit = 10
): Promise<{ balls: BallRecord[]; hasMore: boolean } | null> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) return null;

  const safeLimit = Math.min(Math.max(1, limit), 50);
  const rows = await prisma.ball.findMany({
    where: {
      matchId,
      seq: { lt: beforeSeq },
    },
    orderBy: { seq: "desc" },
    take: safeLimit + 1,
  });

  const hasMore = rows.length > safeLimit;
  const sliced = rows.slice(0, safeLimit);
  const seqs = sliced.map((b) => b.seq);

  const commentaries =
    seqs.length > 0
      ? await prisma.commentary.findMany({
          where: { matchId, ballSeq: { in: seqs } },
        })
      : [];
  const commentaryMap = indexCommentaries(commentaries);

  return {
    balls: sliced
      .reverse()
      .map((b) => serializeBall(b, commentaryMap.get(b.seq) ?? null)),
    hasMore,
  };
}

export async function getChatMessagesBefore(
  matchId: string,
  beforeIso?: string,
  limit = 15
): Promise<{ messages: ChatMessageDTO[]; hasMore: boolean }> {
  const safeLimit = Math.min(Math.max(1, limit), 50);
  const beforeDate = beforeIso ? new Date(beforeIso) : null;

  const rows = await prisma.chatMessage.findMany({
    where: {
      matchId,
      moderationStatus: "APPROVED",
      ...(beforeDate && !Number.isNaN(beforeDate.getTime())
        ? { createdAt: { lt: beforeDate } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: safeLimit + 1,
    include: { user: { select: { name: true } } },
  });

  const hasMore = rows.length > safeLimit;
  return {
    messages: rows.slice(0, safeLimit).reverse().map(serializeChatMessage),
    hasMore,
  };
}

export async function getMatchDetail(
  matchId: string,
  options?: { ballLimit?: number; chatLimit?: number }
): Promise<{
  match: MatchSummaryDTO;
  balls: BallRecord[];
  chatMessages: ChatMessageDTO[];
  summaries: InningsSummaryDTO[];
  totalBalls: number;
  hasMoreBalls: boolean;
  hasMoreChat: boolean;
} | null> {
  if (matchId === DEMO_MATCH_ID) {
    await ensureDemoMatch();
  }

  const ballLimit = options?.ballLimit;
  const chatLimit = options?.chatLimit ?? 50;

  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      balls: { orderBy: { seq: "asc" } },
      commentaries: true,
      summaries: { orderBy: { innings: "asc" } },
      chatMessages: {
        where: { moderationStatus: "APPROVED" },
        orderBy: { createdAt: "desc" },
        take: chatLimit + 1,
        include: {
          user: { select: { name: true } },
        },
      },
    },
  });

  if (!match) {
    return getArchivePreviewDetail(matchId);
  }

  const commentaryMap = indexCommentaries(match.commentaries);
  const allBalls = match.balls.map((b) =>
    serializeBall(b, commentaryMap.get(b.seq) ?? null)
  );

  const summary = buildMatchSummary(
    {
      id: match.id,
      title: match.title,
      teamA: match.teamA,
      teamB: match.teamB,
      status: match.status,
      currentInnings: match.currentInnings,
      maxOvers: match.maxOvers,
      targetScore: match.targetScore,
    },
    allBalls
  );

  const hasMoreBalls =
    typeof ballLimit === "number" && ballLimit > 0 && allBalls.length > ballLimit;
  const viewportBalls =
    typeof ballLimit === "number" && ballLimit > 0
      ? allBalls.slice(-ballLimit)
      : allBalls;

  const hasMoreChat = match.chatMessages.length > chatLimit;
  const chatMessages = match.chatMessages
    .slice(0, chatLimit)
    .reverse()
    .map((msg) => serializeChatMessage(msg));

  const summaries: InningsSummaryDTO[] = match.summaries.map((s) => ({
    innings: s.innings,
    summary: s.summary,
    highlights: parseHighlightsFromDb(s.highlights),
    createdAt: s.createdAt.toISOString(),
  }));

  return {
    match: summary,
    balls: viewportBalls,
    chatMessages,
    summaries,
    totalBalls: allBalls.length,
    hasMoreBalls,
    hasMoreChat,
  };
}
