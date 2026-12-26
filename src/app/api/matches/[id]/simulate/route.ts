import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { jsonError } from "@/lib/http/responses";
import { formatZodError, simulateSchema } from "@/lib/validation/schemas";
import {
  promoteNextQueuedMatch,
  resetMatchSimulation,
  stepMatchSimulation,
} from "@/server/simulator/engine";
import { triggerWorkerControl } from "@/server/services/realtime-bridge";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return jsonError("Authentication required", 401);
  }

  if (user.role !== "admin") {
    return jsonError("Forbidden: admin role required", 403);
  }

  try {
    const { id } = await context.params;
    const rawBody = await request.json().catch(() => ({}));
    const parsed = simulateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonError(formatZodError(parsed.error), 400);
    }

    const action = parsed.data.action;

    if (action === "start" || action === "pause") {
      const ok = await triggerWorkerControl(id, action);
      return NextResponse.json(
        {
          ok: true,
          action,
          workerNotified: ok,
        },
        { status: 200 }
      );
    }

    if (action === "reset") {
      await resetMatchSimulation(id);
      await triggerWorkerControl(id, "reset");
      return NextResponse.json({ ok: true, action: "reset" }, { status: 200 });
    }

    if (action === "next") {
      await promoteNextQueuedMatch(id);
      return NextResponse.json({ ok: true, action: "next" }, { status: 200 });
    }

    const stepped = await stepMatchSimulation(id, Math.random, { bypassWait: true });
    return NextResponse.json(
      {
        ok: true,
        action: "step",
        ball: stepped.ball,
        inningsCompleted: stepped.inningsCompleted,
        matchReset: stepped.matchReset,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("[Simulate] Error:", err instanceof Error ? err.message : err);
    return jsonError(
      err instanceof Error ? err.message : "Simulation command failed",
      500
    );
  }
}
