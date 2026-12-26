import { NextRequest, NextResponse } from "next/server";
import { getBallsBefore, getBallsSince } from "@/server/services/match-service";
import { jsonError } from "@/lib/http/responses";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const beforeSeqParam = request.nextUrl.searchParams.get("beforeSeq");
    const limitParam = request.nextUrl.searchParams.get("limit");

    if (beforeSeqParam !== null && beforeSeqParam.trim() !== "") {
      const beforeSeq = Number(beforeSeqParam);
      if (!Number.isInteger(beforeSeq) || beforeSeq < 0) {
        return jsonError("Query parameter 'beforeSeq' must be a non-negative integer", 400);
      }
      const limit =
        limitParam && Number.isInteger(Number(limitParam)) && Number(limitParam) > 0
          ? Number(limitParam)
          : 10;
      const paged = await getBallsBefore(id, beforeSeq, limit);
      if (!paged) {
        return jsonError("Match not found", 404);
      }
      return NextResponse.json(paged, { status: 200 });
    }

    const sinceParam = request.nextUrl.searchParams.get("since");
    let sinceSeq = 0;

    if (sinceParam !== null && sinceParam.trim() !== "") {
      const parsed = Number(sinceParam);
      if (!Number.isInteger(parsed) || parsed < 0) {
        return jsonError("Query parameter 'since' must be a non-negative integer", 400);
      }
      sinceSeq = parsed;
    }

    const balls = await getBallsSince(id, sinceSeq);
    if (!balls) {
      return jsonError("Match not found", 404);
    }

    return NextResponse.json({ balls }, { status: 200 });
  } catch (err) {
    console.error("[Balls] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to load ball history", 500);
  }
}
