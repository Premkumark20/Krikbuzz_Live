import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getServerEnv, isGeminiConfigured } from "@/config/env";
import { prisma } from "@/lib/db/prisma";
import { jsonError } from "@/lib/http/responses";
import { DEMO_MATCH_ID, ensureDemoMatch } from "@/server/services/match-service";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return jsonError("Authentication required", 401);
  }
  if (user.role !== "admin") {
    return jsonError("Forbidden: admin role required", 403);
  }

  try {
    await ensureDemoMatch();
    const env = getServerEnv();

    const [match, ballCount, lease, commentaryCount] = await Promise.all([
      prisma.match.findUnique({ where: { id: DEMO_MATCH_ID } }),
      prisma.ball.count({ where: { matchId: DEMO_MATCH_ID } }),
      prisma.simulatorLease.findUnique({ where: { matchId: DEMO_MATCH_ID } }),
      prisma.commentary.count({ where: { matchId: DEMO_MATCH_ID } }),
    ]);

    let workerHealth: Record<string, unknown> | null = null;
    try {
      const res = await fetch(`${env.realtimeInternalUrl}/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        workerHealth = (await res.json()) as Record<string, unknown>;
      }
    } catch {
      workerHealth = null;
    }

    return NextResponse.json(
      {
        database: "connected",
        geminiConfigured: isGeminiConfigured(),
        match,
        ballCount,
        commentaryCount,
        lease,
        worker: workerHealth ?? { status: "unreachable" },
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("[AdminStatus] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to fetch admin diagnostics", 500);
  }
}
