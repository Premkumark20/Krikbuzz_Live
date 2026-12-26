import "dotenv/config";
import http from "node:http";
import crypto from "node:crypto";
import { WebSocketServer } from "ws";
import { getServerEnv } from "@/config/env";
import { prisma } from "@/lib/db/prisma";
import { ensureDemoMatch, DEMO_MATCH_ID } from "@/server/services/match-service";
import { registerLocalEventPublisher } from "@/server/services/realtime-bridge";
import {
  resetMatchSimulation,
  stepMatchSimulation,
} from "@/server/simulator/engine";
import { WebSocketMatchHub } from "@/server/websocket/hub";
import { RedisPubSubBridge } from "@/server/websocket/redis-pubsub";
import { WebSocketServerEvent } from "@/types/cricket";

const SIMULATOR_INTERVAL_MS = 2500;
const LEASE_TTL_MS = 10_000;

export async function startRealtimeServer(options?: {
  port?: number;
  host?: string;
  enableAutoSimulator?: boolean;
  redisUrl?: string;
  requestHandler?: http.RequestListener;
}) {
  const env = getServerEnv();
  const envPort = Number(process.env.PORT);
  const port =
    options?.port !== undefined
      ? options.port
      : Number.isFinite(envPort) && envPort > 0
        ? envPort
        : env.wsPort;
  const host = options?.host ?? "0.0.0.0";
  const enableAutoSimulator = options?.enableAutoSimulator ?? true;
  const redisUrl = options?.redisUrl ?? env.redisUrl;
  const ownerId = crypto.randomUUID();
  const hub = new WebSocketMatchHub();
  let redisBridge: RedisPubSubBridge | null = null;

  let simulatorEnabled = enableAutoSimulator;
  let simulatorTimer: NodeJS.Timeout | null = null;
  let stepping = false;
  let loggedWaitingState = false;

  const publishAcrossCluster = (matchId: string, event: WebSocketServerEvent) => {
    hub.broadcast(matchId, event);
    redisBridge?.publish(matchId, event);
  };

  if (redisUrl) {
    redisBridge = new RedisPubSubBridge({
      redisUrl,
      originId: ownerId,
      onRemoteEvent: (matchId, event) => {
        hub.broadcast(matchId, event);
      },
    });
    try {
      await redisBridge.connect();
      console.log("[Realtime] Redis Pub/Sub bridge connected for multi-instance fanout.");
    } catch (err) {
      console.warn(
        "[Realtime] Redis Pub/Sub connection failed; falling back to local hub:",
        err instanceof Error ? err.message : err
      );
      await redisBridge.close().catch(() => undefined);
      redisBridge = null;
    }
  }

  registerLocalEventPublisher((matchId, event) => {
    publishAcrossCluster(matchId, event);
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          clients: hub.totalClients,
          simulatorRunning: simulatorEnabled,
          ownerId,
        })
      );
      return;
    }

    if (req.method === "POST" && url.pathname === "/internal/publish") {
      const secret = req.headers["x-simulator-secret"];
      if (secret !== env.simulatorSecret) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }

      try {
        const body = await readJsonBody<{
          matchId: string;
          event: WebSocketServerEvent;
        }>(req);
        publishAcrossCluster(body.matchId, body.event);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid payload" }));
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/internal/control") {
      const secret = req.headers["x-simulator-secret"];
      if (secret !== env.simulatorSecret) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }

      try {
        const body = await readJsonBody<{
          matchId?: string;
          action: "start" | "pause" | "reset";
        }>(req);
        const matchId = body.matchId || DEMO_MATCH_ID;
        if (body.action === "start") {
          simulatorEnabled = true;
        } else if (body.action === "pause") {
          simulatorEnabled = false;
        } else if (body.action === "reset") {
          await resetMatchSimulation(matchId);
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, simulatorRunning: simulatorEnabled }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : "Control failed",
          })
        );
      }
      return;
    }

    if (options?.requestHandler) {
      options.requestHandler(req, res);
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (url.pathname !== "/ws") {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const matchId = url.searchParams.get("matchId")?.trim() ?? "";
      const sinceRaw = url.searchParams.get("since");
      const parsedSince = sinceRaw !== null ? Number(sinceRaw) : 0;
      const sinceSeq =
        Number.isFinite(parsedSince) && parsedSince >= 0
          ? Math.floor(parsedSince)
          : 0;

      void hub.handleConnection(ws, matchId, sinceSeq);
    });
  });

  async function acquireOrRenewLease(matchId: string): Promise<boolean> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + LEASE_TTL_MS);

    try {
      const existing = await prisma.simulatorLease.findUnique({
        where: { matchId },
      });

      if (!existing) {
        await prisma.simulatorLease.create({
          data: {
            matchId,
            ownerId,
            isRunning: simulatorEnabled,
            expiresAt,
          },
        });
        return true;
      }

      if (existing.ownerId === ownerId || existing.expiresAt < now) {
        const updated = await prisma.simulatorLease.updateMany({
          where: {
            matchId,
            OR: [{ ownerId }, { expiresAt: { lt: now } }],
          },
          data: {
            ownerId,
            isRunning: simulatorEnabled,
            expiresAt,
          },
        });
        return updated.count > 0;
      }

      return false;
    } catch {
      return false;
    }
  }

  async function tickSimulator(): Promise<void> {
    if (!simulatorEnabled || stepping) return;
    stepping = true;
    try {
      await ensureDemoMatch();
      const hasLease = await acquireOrRenewLease(DEMO_MATCH_ID);
      if (!hasLease) return;

      const stepped = await stepMatchSimulation(DEMO_MATCH_ID);
      if (stepped.waitingForNextMatch) {
        if (!loggedWaitingState) {
          console.log(
            `[Simulator] ${DEMO_MATCH_ID} completed — paused ball generation until next scheduled start.`
          );
          loggedWaitingState = true;
        }
      } else if (stepped.ball) {
        loggedWaitingState = false;
        console.log(
          `[Simulator] ${DEMO_MATCH_ID} seq=${stepped.ball.seq} ${stepped.ball.overNumber - 1}.${stepped.ball.ballNumber} ${stepped.ball.batsman} ${stepped.ball.runs}r${stepped.ball.isWicket ? " W" : ""}`
        );
      }
    } catch (err) {
      console.error(
        "[Simulator] Tick failed:",
        err instanceof Error ? err.message : err
      );
    } finally {
      stepping = false;
    }
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  if (enableAutoSimulator) {
    await ensureDemoMatch().catch(() => undefined);
    simulatorTimer = setInterval(() => {
      void tickSimulator();
    }, SIMULATOR_INTERVAL_MS);
  }

  async function stop(): Promise<void> {
    simulatorEnabled = false;
    if (simulatorTimer) {
      clearInterval(simulatorTimer);
      simulatorTimer = null;
    }
    if (redisBridge) {
      await redisBridge.close().catch(() => undefined);
      redisBridge = null;
    }
    try {
      await prisma.simulatorLease.deleteMany({
        where: { ownerId },
      });
    } catch {
      // Ignore cleanup errors during shutdown
    }
    for (const client of wss.clients) {
      client.close(1001, "Server shutting down");
    }
    await new Promise<void>((resolve) => {
      wss.close(() => {
        server.close(() => resolve());
      });
    });
  }

  return {
    server,
    wss,
    hub,
    port,
    host,
    ownerId,
    publishClusterEvent: publishAcrossCluster,
    stop,
  };
}

function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf-8");
        resolve(JSON.parse(text || "{}") as T);
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

// Run standalone when executed directly (`pnpm run worker`)
const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, "/").endsWith("src/server/realtime-server.ts");

if (isDirectRun) {
  startRealtimeServer()
    .then(({ port, host, stop }) => {
      console.log(`[Realtime] WebSocket & Simulator listening on ws://${host}:${port}/ws`);

      const shutdown = async () => {
        console.log("[Realtime] Shutting down...");
        await stop();
        await prisma.$disconnect();
        process.exit(0);
      };

      process.on("SIGINT", () => void shutdown());
      process.on("SIGTERM", () => void shutdown());
    })
    .catch((err) => {
      console.error("[Realtime] Failed to start:", err);
      process.exit(1);
    });
}
