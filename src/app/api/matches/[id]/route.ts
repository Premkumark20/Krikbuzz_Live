import { NextRequest, NextResponse } from "next/server";
import { getMatchDetail } from "@/server/services/match-service";
import { jsonError } from "@/lib/http/responses";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const ballLimitParam = request.nextUrl.searchParams.get("ballLimit");
    const chatLimitParam = request.nextUrl.searchParams.get("chatLimit");

    const ballLimit =
      ballLimitParam && Number.isInteger(Number(ballLimitParam)) && Number(ballLimitParam) > 0
        ? Math.min(Number(ballLimitParam), 100)
        : undefined;
    const chatLimit =
      chatLimitParam && Number.isInteger(Number(chatLimitParam)) && Number(chatLimitParam) > 0
        ? Math.min(Number(chatLimitParam), 50)
        : undefined;

    const detail = await getMatchDetail(id, { ballLimit, chatLimit });
    if (!detail) {
      return jsonError("Match not found", 404);
    }
    return NextResponse.json(detail, { status: 200 });
  } catch (err) {
    console.error("[MatchDetail] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to load match details", 500);
  }
}
