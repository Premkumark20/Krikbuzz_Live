import { prisma } from "@/lib/db/prisma";
import { serializeChatMessage } from "@/lib/db/serializers";
import { moderateChatMessage } from "@/lib/ai/moderation";
import { publishMatchEvent } from "@/server/services/realtime-bridge";
import { ChatMessageDTO } from "@/types/cricket";

const RATE_LIMIT_WINDOW_MS = 10_000;
const RATE_LIMIT_MAX_MESSAGES = 5;

const memoryRateWindow = new Map<string, number[]>();

export function resetChatRateLimitMemory(): void {
  memoryRateWindow.clear();
}

export class ChatError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
  }
}

async function isRateLimited(userId: string): Promise<boolean> {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  const recentTimestamps = (memoryRateWindow.get(userId) ?? []).filter(
    (ts) => ts > cutoff
  );

  if (recentTimestamps.length >= RATE_LIMIT_MAX_MESSAGES) {
    memoryRateWindow.set(userId, recentTimestamps);
    return true;
  }

  // Verify against persisted messages as well (multi-instance / serverless safety)
  const dbRecentCount = await prisma.chatMessage.count({
    where: {
      userId,
      createdAt: {
        gte: new Date(cutoff),
      },
    },
  });

  if (dbRecentCount >= RATE_LIMIT_MAX_MESSAGES) {
    return true;
  }

  recentTimestamps.push(now);
  memoryRateWindow.set(userId, recentTimestamps);
  return false;
}

export async function postMatchChatMessage(input: {
  userId: string;
  matchId: string;
  text: string;
}): Promise<ChatMessageDTO> {
  const match = await prisma.match.findUnique({
    where: { id: input.matchId },
    select: { id: true },
  });

  if (!match) {
    throw new ChatError("Match not found", 404);
  }

  if (await isRateLimited(input.userId)) {
    throw new ChatError(
      "Rate limit exceeded: maximum 5 messages per 10 seconds",
      429
    );
  }

  const moderation = await moderateChatMessage(input.text);
  if (moderation.decision === "rejected") {
    throw new ChatError(moderation.reason, 422);
  }
  if (moderation.decision === "unavailable") {
    throw new ChatError(moderation.reason, 503);
  }

  const saved = await prisma.chatMessage.create({
    data: {
      userId: input.userId,
      matchId: input.matchId,
      text: input.text,
      moderationStatus: "APPROVED",
    },
    include: {
      user: { select: { name: true } },
    },
  });

  const dto = serializeChatMessage(saved);
  await publishMatchEvent(input.matchId, {
    type: "chat",
    matchId: input.matchId,
    message: dto,
  });

  return dto;
}
