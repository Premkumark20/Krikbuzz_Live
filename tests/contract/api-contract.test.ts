import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import path from "node:path";
import { NextRequest } from "next/server";

// Configure real SQLite3 test database and keep contract tests offline before importing env
const testDbUrl = `file:${path
  .resolve(process.cwd(), "prisma/test.db")
  .replace(/\\/g, "/")}`;
process.env.DATABASE_URL = testDbUrl;
process.env.GEMINI_API_KEY = "";

vi.mock("@/server/services/realtime-bridge", () => ({
  publishMatchEvent: vi.fn(async () => undefined),
  triggerWorkerControl: vi.fn(async () => true),
}));

import { prisma, getDatabaseDialect } from "@/lib/db/prisma";
import { ensureSqliteTablesExist } from "@/lib/db/ensure-schema";
import { hashPassword } from "@/lib/auth/password";
import { signAuthToken } from "@/lib/auth/jwt";
import { GET as getHealth } from "@/app/api/health/route";
import { POST as postSignup } from "@/app/api/auth/signup/route";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMe } from "@/app/api/auth/me/route";
import { GET as getMatches } from "@/app/api/matches/route";
import { GET as getBalls } from "@/app/api/matches/[id]/balls/route";
import { POST as postPrediction } from "@/app/api/matches/[id]/predictions/route";
import { GET as getLeaderboard } from "@/app/api/matches/[id]/leaderboard/route";
import { POST as postChat } from "@/app/api/matches/[id]/chat/route";
import { POST as postAsk } from "@/app/api/matches/[id]/ask/route";
import { POST as postSimulate } from "@/app/api/matches/[id]/simulate/route";
import { resetChatRateLimitMemory } from "@/server/services/chat-service";
import { scoreCompletedOver } from "@/server/services/prediction-service";
import { ensureDemoMatch } from "@/server/services/match-service";
import { ensureUpcomingQueue, stepMatchSimulation } from "@/server/simulator/engine";

function makeJsonReq(url: string, body: unknown, token?: string): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("API Contract Tests (Real SQLite3 Persistence)", () => {
  beforeAll(async () => {
    await ensureSqliteTablesExist(
      (sql) => prisma.$executeRawUnsafe(sql),
      "sqlite",
      (sql) => prisma.$queryRawUnsafe(sql)
    );
  });

  beforeEach(async () => {
    await prisma.commentary.deleteMany();
    await prisma.chatMessage.deleteMany();
    await prisma.prediction.deleteMany();
    await prisma.ball.deleteMany();
    await prisma.inningsSummary.deleteMany();
    await prisma.simulatorLease.deleteMany();
    await prisma.match.deleteMany();
    await prisma.user.deleteMany();
    await ensureDemoMatch();
    resetChatRateLimitMemory();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("uses sqlite dialect locally and returns exact { status: 'ok' } on /api/health", async () => {
    expect(getDatabaseDialect()).toBe("sqlite");
    const res = await getHealth();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("POST /api/auth/signup & /api/auth/login enforce roles and password hashing", async () => {
    const signupRes = await postSignup(
      makeJsonReq("http://localhost:3000/api/auth/signup", {
        name: "Cricket Fan",
        email: "fan@example.com",
        password: "securePassword123",
        role: "admin", // Attempted role escalation must be ignored
      })
    );
    expect(signupRes.status).toBe(201);
    const signupJson = await signupRes.json();
    expect(signupJson.user.role).toBe("fan");
    expect(signupJson.user.passwordHash).toBeUndefined();
    expect(typeof signupJson.token).toBe("string");

    // Duplicate email rejected with 409
    const dupRes = await postSignup(
      makeJsonReq("http://localhost:3000/api/auth/signup", {
        name: "Cricket Fan",
        email: "fan@example.com",
        password: "securePassword123",
      })
    );
    expect(dupRes.status).toBe(409);

    // Invalid password rejected with 401
    const badLogin = await postLogin(
      makeJsonReq("http://localhost:3000/api/auth/login", {
        email: "fan@example.com",
        password: "wrongPassword",
      })
    );
    expect(badLogin.status).toBe(401);

    // Valid login succeeds
    const goodLogin = await postLogin(
      makeJsonReq("http://localhost:3000/api/auth/login", {
        email: "fan@example.com",
        password: "securePassword123",
      })
    );
    expect(goodLogin.status).toBe(200);

    // If user is deleted from DB, stale JWT must fail session validation
    await prisma.user.deleteMany({ where: { email: "fan@example.com" } });
    const staleMeRes = await getMe(
      new NextRequest("http://localhost:3000/api/auth/me", {
        headers: { Authorization: `Bearer ${signupJson.token}` },
      })
    );
    expect(staleMeRes.status).toBe(200);
    const staleMeJson = await staleMeRes.json();
    expect(staleMeJson).toEqual({ authenticated: false, user: null });
  });

  it("enforces admin role on /api/matches/demo/simulate and returns ordered balls", async () => {
    const fanHash = await hashPassword("Password123!");
    const fan = await prisma.user.create({
      data: {
        name: "Fan",
        email: "f@x.com",
        passwordHash: fanHash,
        role: "FAN",
      },
    });
    const admin = await prisma.user.create({
      data: {
        name: "Admin",
        email: "a@x.com",
        passwordHash: fanHash,
        role: "ADMIN",
      },
    });

    const fanToken = await signAuthToken({
      id: fan.id,
      name: fan.name,
      email: fan.email,
      role: "fan",
    });
    const adminToken = await signAuthToken({
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: "admin",
    });

    // Unauthenticated -> 401
    const noAuth = await postSimulate(
      makeJsonReq("http://localhost:3000/api/matches/demo/simulate", {}),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(noAuth.status).toBe(401);

    // Fan -> 403
    const fanRes = await postSimulate(
      makeJsonReq("http://localhost:3000/api/matches/demo/simulate", {}, fanToken),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(fanRes.status).toBe(403);

    // Admin steps 2 balls -> 200
    const adminRes1 = await postSimulate(
      makeJsonReq("http://localhost:3000/api/matches/demo/simulate", {}, adminToken),
      { params: Promise.resolve({ id: "demo" }) }
    );
    const adminRes2 = await postSimulate(
      makeJsonReq("http://localhost:3000/api/matches/demo/simulate", {}, adminToken),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(adminRes1.status).toBe(200);
    expect(adminRes2.status).toBe(200);

    const matchesRes = await getMatches(
      new NextRequest("http://localhost:3000/api/matches")
    );
    expect(matchesRes.status).toBe(200);
    const matchesJson = await matchesRes.json();
    expect(matchesJson.matches[0].id).toBe("demo");

    const ballsRes = await getBalls(
      new NextRequest("http://localhost:3000/api/matches/demo/balls?since=1"),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(ballsRes.status).toBe(200);
    const ballsJson = await ballsRes.json();
    expect(ballsJson.balls).toHaveLength(1);
    expect(ballsJson.balls[0].seq).toBe(2);

    // Viewport pagination: beforeSeq=2&limit=1 returns seq 1 with hasMore=false
    const pagedBallsRes = await getBalls(
      new NextRequest("http://localhost:3000/api/matches/demo/balls?beforeSeq=2&limit=1"),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(pagedBallsRes.status).toBe(200);
    const pagedBallsJson = await pagedBallsRes.json();
    expect(pagedBallsJson.balls).toHaveLength(1);
    expect(pagedBallsJson.balls[0].seq).toBe(1);
    expect(pagedBallsJson.hasMore).toBe(false);

    // Ask the Match grounded answer
    const askRes = await postAsk(
      makeJsonReq("http://localhost:3000/api/matches/demo/ask", {
        question: "How many balls have been bowled?",
      }),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(askRes.status).toBe(200);
    const askJson = await askRes.json();
    expect(askJson.answer).toContain("deliveries recorded");
  });

  it("enforces prediction locking, scoring, leaderboard, chat rate limit & moderation", async () => {
    const fan = await prisma.user.create({
      data: {
        name: "Fan One",
        email: "f@x.com",
        passwordHash: "hash",
        role: "FAN",
      },
    });
    const fanToken = await signAuthToken({
      id: fan.id,
      name: fan.name,
      email: fan.email,
      role: "fan",
    });

    // Valid prediction for over 1 before over 1 starts
    const predRes = await postPrediction(
      makeJsonReq(
        "http://localhost:3000/api/matches/demo/predictions",
        { innings: 1, over: 1, bucket: "6-10" },
        fanToken
      ),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(predRes.status).toBe(201);

    // Leaderboard immediately includes pending prediction (0 pts, 1 pred) before over completes
    const pendingLbRes = await getLeaderboard(
      new NextRequest("http://localhost:3000/api/matches/demo/leaderboard"),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(pendingLbRes.status).toBe(200);
    const pendingLbJson = await pendingLbRes.json();
    expect(pendingLbJson.leaderboard[0]).toMatchObject({
      rank: 1,
      name: "Fan One",
      totalPoints: 0,
      totalPredictions: 1,
    });

    // Duplicate prediction rejected -> 409 via real SQLite unique constraint
    const dupPred = await postPrediction(
      makeJsonReq(
        "http://localhost:3000/api/matches/demo/predictions",
        { innings: 1, over: 1, bucket: "0-5" },
        fanToken
      ),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(dupPred.status).toBe(409);

    // Simulate 6 legal balls (6 runs total -> bucket 6-10 -> exact 10 pts)
    for (let i = 1; i <= 6; i++) {
      await prisma.ball.create({
        data: {
          matchId: "demo",
          seq: i,
          innings: 1,
          overNumber: 1,
          ballNumber: i,
          runs: 1,
          batsmanRuns: 1,
          extras: 0,
          extraType: "NONE",
          isLegal: true,
          isWicket: false,
          wicketType: null,
          batsman: "R. Sharma",
          bowler: "M. Starc",
        },
      });
    }

    // Over 1 is now locked -> 409
    const lockedPred = await postPrediction(
      makeJsonReq(
        "http://localhost:3000/api/matches/demo/predictions",
        { innings: 1, over: 1, bucket: "6-10" },
        fanToken
      ),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(lockedPred.status).toBe(409);

    await scoreCompletedOver("demo", 1, 1);
    const lbRes = await getLeaderboard(
      new NextRequest("http://localhost:3000/api/matches/demo/leaderboard"),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(lbRes.status).toBe(200);
    const lbJson = await lbRes.json();
    expect(lbJson.leaderboard[0]).toMatchObject({
      rank: 1,
      name: "Fan One",
      totalPoints: 10,
      correctPredictions: 1,
    });

    // Chat moderation rejection -> 422
    const badChat = await postChat(
      makeJsonReq(
        "http://localhost:3000/api/matches/demo/chat",
        { text: "You are a bastard!" },
        fanToken
      ),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(badChat.status).toBe(422);

    // Reset rate window before testing the exact 5 messages / 10s quota
    resetChatRateLimitMemory();

    // Chat rate limit: 5 allowed in 10s, 6th returns 429
    for (let i = 1; i <= 5; i++) {
      const okChat = await postChat(
        makeJsonReq(
          "http://localhost:3000/api/matches/demo/chat",
          { text: `Great shot #${i}!` },
          fanToken
        ),
        { params: Promise.resolve({ id: "demo" }) }
      );
      expect(okChat.status).toBe(201);
    }

    const rateLimitedChat = await postChat(
      makeJsonReq(
        "http://localhost:3000/api/matches/demo/chat",
        { text: "Sixth message in 10s" },
        fanToken
      ),
      { params: Promise.resolve({ id: "demo" }) }
    );
    expect(rateLimitedChat.status).toBe(429);
  });

  it("waits during the 10s intermission then promotes queued upcoming match and refills 3-8h queue to 2", async () => {
    await ensureUpcomingQueue(2);
    const futureMs = Date.now() + 4 * 60 * 60 * 1000;

    // Replace upcoming queue with a 4h scheduled fixture and just-completed demo match
    await prisma.match.deleteMany({ where: { status: "UPCOMING" } });
    await prisma.match.create({
      data: {
        id: `upcoming-at-${futureMs}-1`,
        title: "Scheduled Future Match",
        teamA: "England",
        teamB: "South Africa",
        status: "UPCOMING",
        currentInnings: 1,
        maxOvers: 5,
      },
    });
    await prisma.match.update({
      where: { id: "demo" },
      data: { status: "COMPLETED", updatedAt: new Date() },
    });

    // Must wait during the 10s intermission right after match completion
    const blocked = await stepMatchSimulation("demo");
    expect(blocked.waitingForNextMatch).toBe(true);
    expect(blocked.ball).toBeNull();

    // After the 10s intermission passes, demo automatically restarts forever & refills queue
    await prisma.match.update({
      where: { id: "demo" },
      data: { updatedAt: new Date(Date.now() - 15_000) },
    });

    const promoted = await stepMatchSimulation("demo");
    expect(promoted.newMatchStarted).toBe(true);
    expect(promoted.ball).not.toBeNull();

    const updatedDemo = await prisma.match.findUnique({ where: { id: "demo" } });
    expect(updatedDemo?.title).toBe("Scheduled Future Match");
    expect(updatedDemo?.status).toBe("LIVE");

    const remainingUpcoming = await prisma.match.findMany({
      where: { status: "UPCOMING" },
    });
    expect(remainingUpcoming).toHaveLength(2);

    // Seed 7 old completed matches and verify auto-pruning keeps only the newest 5
    for (let i = 1; i <= 7; i += 1) {
      await prisma.match.create({
        data: {
          id: `match-old-${i}`,
          title: `Old Match ${i}`,
          teamA: "India",
          teamB: "Australia",
          status: "COMPLETED",
          currentInnings: 2,
          maxOvers: 5,
          updatedAt: new Date(Date.now() - (10 - i) * 60_000),
        },
      });
    }
    const { pruneOldCompletedMatches } = await import("@/server/simulator/engine");
    const prunedCount = await pruneOldCompletedMatches(5);
    expect(prunedCount).toBe(2);
    const remainingCompleted = await prisma.match.findMany({
      where: { status: "COMPLETED", id: { not: "demo" } },
    });
    expect(remainingCompleted).toHaveLength(5);
  });
});
