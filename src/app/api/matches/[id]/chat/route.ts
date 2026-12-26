import { NextRequest, NextResponse } from "next/server";
import { getChatMessagesBefore } from "@/server/services/match-service";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { jsonError } from "@/lib/http/responses";
import { chatSchema, formatZodError } from "@/lib/validation/schemas";
import {
  ChatError,
  postMatchChatMessage,
} from "@/server/services/chat-service";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const before = request.nextUrl.searchParams.get("before") ?? undefined;
    const limitParam = request.nextUrl.searchParams.get("limit");
    const limit =
      limitParam && Number.isInteger(Number(limitParam)) && Number(limitParam) > 0
        ? Number(limitParam)
        : 15;

    const result = await getChatMessagesBefore(id, before, limit);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    console.error("[Chat GET] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to load chat messages", 500);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return jsonError("Authentication required", 401);
  }

  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = chatSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(formatZodError(parsed.error), 400);
    }

    const message = await postMatchChatMessage({
      userId: user.id,
      matchId: id,
      text: parsed.data.text,
    });

    return NextResponse.json({ message }, { status: 201 });
  } catch (err) {
    if (err instanceof ChatError) {
      return jsonError(err.message, err.statusCode);
    }
    console.error("[Chat POST] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to post chat message", 500);
  }
}
