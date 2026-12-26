import { NextRequest, NextResponse } from "next/server";
import {
  ensureDemoMatch,
  listMatchesWithScores,
  listPreviousMatchesPage,
} from "@/server/services/match-service";
import { ensureUpcomingQueue } from "@/server/simulator/engine";
import { jsonError } from "@/lib/http/responses";

export async function GET(request: NextRequest) {
  try {
    const statusParam = request.nextUrl.searchParams.get("status");
    if (statusParam === "COMPLETED") {
      const limit = Number(request.nextUrl.searchParams.get("limit") || "10");
      const offset = Number(request.nextUrl.searchParams.get("offset") || "0");
      const result = await listPreviousMatchesPage({ limit, offset });
      return NextResponse.json(result, { status: 200 });
    }

    await ensureDemoMatch();
    await ensureUpcomingQueue(2);
    const matches = await listMatchesWithScores();
    return NextResponse.json({ matches }, { status: 200 });
  } catch (err) {
    console.error("[Matches] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to fetch matches", 500);
  }
}
