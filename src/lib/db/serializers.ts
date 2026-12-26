import { Ball, ChatMessage, Commentary, User } from "@prisma/client";
import { AuthUser, BallRecord, ChatMessageDTO, UserRole } from "@/types/cricket";

export function serializeUser(
  user: Pick<User, "id" | "name" | "email" | "role">
): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role.toLowerCase() as UserRole,
  };
}

export function serializeBall(
  ball: Ball,
  commentaryText?: string | null
): BallRecord {
  return {
    id: ball.id,
    matchId: ball.matchId,
    seq: ball.seq,
    innings: ball.innings,
    overNumber: ball.overNumber,
    ballNumber: ball.ballNumber,
    runs: ball.runs,
    batsmanRuns: ball.batsmanRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    isLegal: ball.isLegal,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    batsman: ball.batsman,
    bowler: ball.bowler,
    createdAt: ball.createdAt.toISOString(),
    commentary: commentaryText ?? null,
  };
}

export function serializeChatMessage(
  msg: ChatMessage & { user: Pick<User, "name"> }
): ChatMessageDTO {
  return {
    id: msg.id,
    matchId: msg.matchId,
    userId: msg.userId,
    userName: msg.user.name,
    text: msg.text,
    createdAt: msg.createdAt.toISOString(),
  };
}

export function indexCommentaries(
  commentaries: Pick<Commentary, "ballSeq" | "text">[]
): Map<number, string> {
  const map = new Map<number, string>();
  for (const item of commentaries) {
    map.set(item.ballSeq, item.text);
  }
  return map;
}
