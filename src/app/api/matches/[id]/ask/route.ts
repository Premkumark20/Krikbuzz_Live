import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getMatchDetail } from "@/server/services/match-service";
import { buildMatchFactSheet } from "@/lib/cricket/stats";
import { answerMatchQuestion } from "@/lib/ai/ask";
import { askSchema, formatZodError } from "@/lib/validation/schemas";
import { jsonError } from "@/lib/http/responses";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = askSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(formatZodError(parsed.error), 400);
    }

    const user = await getAuthenticatedUser(request);
    const detail = await getMatchDetail(id);
    if (!detail) {
      return jsonError("Match not found", 404);
    }

    const factSheet = buildMatchFactSheet(detail.match, detail.balls);
    const result = await answerMatchQuestion(
      parsed.data.question,
      factSheet,
      undefined,
      { userName: user?.name ?? null }
    );

    return NextResponse.json(
      {
        answer: result.answer,
        groundedBy: result.groundedBy,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("[Ask] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to answer question", 500);
  }
}
