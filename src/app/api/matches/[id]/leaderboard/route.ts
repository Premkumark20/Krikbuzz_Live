import { NextRequest, NextResponse } from "next/server";
import { getMatchLeaderboard } from "@/server/services/prediction-service";
import { prisma } from "@/lib/db/prisma";
import { jsonError } from "@/lib/http/responses";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const match = await prisma.match.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!match) {
      return jsonError("Match not found", 404);
    }

    const fullLeaderboard = await getMatchLeaderboard(id);
    const limitParam = request.nextUrl.searchParams.get("limit");
    const offsetParam = request.nextUrl.searchParams.get("offset");

    if (limitParam !== null) {
      const limit = Math.min(Math.max(1, Number(limitParam) || 10), 50);
      const offset = Math.max(0, Number(offsetParam) || 0);
      const page = fullLeaderboard.slice(offset, offset + limit);
      return NextResponse.json(
        {
          leaderboard: page,
          total: fullLeaderboard.length,
          hasMore: offset + limit < fullLeaderboard.length,
        },
        { status: 200 }
      );
    }

    return NextResponse.json({ leaderboard: fullLeaderboard }, { status: 200 });
  } catch (err) {
    console.error("[Leaderboard] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to load leaderboard", 500);
  }
}
