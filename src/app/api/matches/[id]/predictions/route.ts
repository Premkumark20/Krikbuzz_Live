import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { jsonError } from "@/lib/http/responses";
import { formatZodError, predictionSchema } from "@/lib/validation/schemas";
import {
  getUserPredictions,
  PredictionError,
  submitPrediction,
} from "@/server/services/prediction-service";
import { publishMatchEvent } from "@/server/services/realtime-bridge";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return jsonError("Authentication required", 401);
  }

  try {
    const { id } = await context.params;
    const predictions = await getUserPredictions(id, user.id);
    return NextResponse.json({ predictions }, { status: 200 });
  } catch (err) {
    console.error("[Predictions GET] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to fetch predictions", 500);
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
    const parsed = predictionSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(formatZodError(parsed.error), 400);
    }

    const prediction = await submitPrediction({
      userId: user.id,
      matchId: id,
      innings: parsed.data.innings,
      over: parsed.data.over,
      bucket: parsed.data.bucket,
    });

    await publishMatchEvent(id, {
      type: "prediction_submitted",
      matchId: id,
      innings: prediction.innings,
      overNumber: prediction.overNumber,
    });

    return NextResponse.json({ prediction }, { status: 201 });
  } catch (err) {
    if (err instanceof PredictionError) {
      return jsonError(err.message, err.statusCode);
    }
    console.error("[Predictions POST] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to submit prediction", 500);
  }
}
