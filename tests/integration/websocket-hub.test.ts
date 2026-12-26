import net from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { BallRecord, WebSocketServerEvent } from "@/types/cricket";

const storedBalls: BallRecord[] = [];
let slowReplayDelayMs = 0;

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    match: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === "demo" ? { id: "demo" } : null
      ),
      upsert: vi.fn(async () => ({ id: "demo" })),
    },
    simulatorLease: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    $disconnect: vi.fn(async () => undefined),
  },
}));

vi.mock("@/server/services/match-service", () => ({
  DEMO_MATCH_ID: "demo",
  ensureDemoMatch: vi.fn(async () => ({ id: "demo" })),
  getBallsSince: vi.fn(async (_matchId: string, sinceSeq: number) => {
    if (slowReplayDelayMs > 0) {
      await new Promise((r) => setTimeout(r, slowReplayDelayMs));
    }
    return storedBalls.filter((b) => b.seq > sinceSeq).sort((a, b) => a.seq - b.seq);
  }),
}));

import { startRealtimeServer } from "@/server/realtime-server";

function makeBall(seq: number): BallRecord {
  return {
    id: `b-${seq}`,
    matchId: "demo",
    seq,
    innings: 1,
    overNumber: Math.floor((seq - 1) / 6) + 1,
    ballNumber: ((seq - 1) % 6) + 1,
    runs: 1,
    batsmanRuns: 1,
    extras: 0,
    extraType: "NONE",
    isLegal: true,
    isWicket: false,
    wicketType: null,
    batsman: "R. Sharma",
    bowler: "M. Starc",
    createdAt: new Date().toISOString(),
  };
}

function openWsClient(url: string): Promise<{
  ws: WebSocket;
  events: WebSocketServerEvent[];
  waitFor: (predicate: (events: WebSocketServerEvent[]) => boolean, timeoutMs?: number) => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const events: WebSocketServerEvent[] = [];
    const listeners: Array<() => void> = [];

    ws.on("message", (raw) => {
      events.push(JSON.parse(raw.toString()) as WebSocketServerEvent);
      for (const fn of listeners) fn();
    });

    ws.once("open", () => {
      resolve({
        ws,
        events,
        waitFor: (predicate, timeoutMs = 4000) =>
          new Promise((res, rej) => {
            if (predicate(events)) return res();
            const timer = setTimeout(() => {
              rej(new Error("Timed out waiting for WebSocket event"));
            }, timeoutMs);
            listeners.push(() => {
              if (predicate(events)) {
                clearTimeout(timer);
                res();
              }
            });
          }),
      });
    });

    ws.once("error", reject);
  });
}

describe("WebSocket Hub Integration, Replay & 50-Client Fanout", () => {
  let stopServer: (() => Promise<void>) | null = null;

  afterEach(async () => {
    storedBalls.length = 0;
    slowReplayDelayMs = 0;
    if (stopServer) {
      await stopServer();
      stopServer = null;
    }
  });

  it("delivers balls to 50 concurrent clients under 1 second and cleans up disconnects", async () => {
    const server = await startRealtimeServer({
      port: 0, // ephemeral port
      host: "127.0.0.1",
      enableAutoSimulator: false,
    });
    stopServer = server.stop;
    const addr = server.server.address();
    const port = typeof addr === "object" && addr ? addr.port : 3001;

    const clients = await Promise.all(
      Array.from({ length: 50 }, () =>
        openWsClient(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`)
      )
    );

    await Promise.all(
      clients.map((c) =>
        c.waitFor((evts) => evts.some((e) => e.type === "connected"))
      )
    );
    expect(server.hub.totalClients).toBe(50);

    const startTime = Date.now();
    const ball1 = makeBall(1);
    storedBalls.push(ball1);
    server.hub.broadcast("demo", { type: "ball", seq: 1, ball: ball1 });

    await Promise.all(
      clients.map((c) =>
        c.waitFor((evts) => evts.some((e) => e.type === "ball" && e.seq === 1))
      )
    );
    const elapsedMs = Date.now() - startTime;
    expect(elapsedMs).toBeLessThan(1000);

    await Promise.all(
      clients.map(
        (c) =>
          new Promise<void>((resolve) => {
            if (c.ws.readyState === WebSocket.CLOSED) return resolve();
            c.ws.once("close", () => resolve());
            c.ws.close();
          })
      )
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(server.hub.totalClients).toBe(0);
  });

  it("replays missed balls in order and prevents replay/live race gaps or duplicates", async () => {
    storedBalls.push(makeBall(1), makeBall(2), makeBall(3));
    slowReplayDelayMs = 80; // Simulate DB query latency during reconnect

    const server = await startRealtimeServer({
      port: 0,
      host: "127.0.0.1",
      enableAutoSimulator: false,
    });
    stopServer = server.stop;
    const addr = server.server.address();
    const port = typeof addr === "object" && addr ? addr.port : 3001;

    const client = await openWsClient(
      `ws://127.0.0.1:${port}/ws?matchId=demo&since=1`
    );

    // Emit live ball #4 WHILE replay DB query is still in flight
    setTimeout(() => {
      const ball4 = makeBall(4);
      storedBalls.push(ball4);
      server.hub.broadcast("demo", { type: "ball", seq: 4, ball: ball4 });
    }, 20);

    await client.waitFor(
      (evts) =>
        evts.some((e) => e.type === "connected") &&
        evts.filter((e) => e.type === "ball").length === 3
    );

    const ballSeqs = client.events
      .filter((e): e is Extract<WebSocketServerEvent, { type: "ball" }> => e.type === "ball")
      .map((e) => e.seq);

    // Since=1 -> must receive exactly [2, 3, 4] with zero gaps and zero duplicates
    expect(ballSeqs).toEqual([2, 3, 4]);
    client.ws.close();
  });

  it("rejects invalid match IDs cleanly", async () => {
    const server = await startRealtimeServer({
      port: 0,
      host: "127.0.0.1",
      enableAutoSimulator: false,
    });
    stopServer = server.stop;
    const addr = server.server.address();
    const port = typeof addr === "object" && addr ? addr.port : 3001;

    const client = await openWsClient(
      `ws://127.0.0.1:${port}/ws?matchId=unknown-match&since=0`
    );

    await client.waitFor((evts) => evts.some((e) => e.type === "error"));
    expect(client.events.some((e) => e.type === "error")).toBe(true);
  });

  it("serves unified HTTP requestHandler alongside /ws on the same port", async () => {
    const server = await startRealtimeServer({
      port: 0,
      host: "127.0.0.1",
      enableAutoSimulator: false,
      requestHandler: (req, res) => {
        if (req.url === "/api/health") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ status: "ok" }));
          return;
        }
        res.writeHead(404);
        res.end();
      },
    });
    stopServer = server.stop;
    const port = (server.server.address() as net.AddressInfo).port;

    const httpRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(httpRes.status).toBe(200);
    expect(await httpRes.json()).toEqual({ status: "ok" });

    const client = await openWsClient(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    await client.waitFor((evts) => evts.some((e) => e.type === "connected"));
    expect(client.events.some((e) => e.type === "connected")).toBe(true);
    client.ws.close();
  });

  it("fans out match events across 2 WebSocket server instances via Redis Pub/Sub (G1)", async () => {
    // Lightweight in-test RESP2 Pub/Sub broker mimicking Redis PUBLISH/SUBSCRIBE
    const subscribers = new Map<string, Set<net.Socket>>();
    const encodeBulk = (str: string) => `$${Buffer.byteLength(str, "utf8")}\r\n${str}\r\n`;
    const redisServer = net.createServer((socket) => {
      let buf = Buffer.alloc(0);
      socket.on("data", (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length > 0) {
          const text = buf.toString("utf8");
          const lines = text.split("\r\n");
          if (lines[0]?.startsWith("*")) {
            const argc = Number(lines[0].slice(1));
            const neededLines = 1 + argc * 2;
            if (lines.length < neededLines + 1) break;
            const args: string[] = [];
            for (let i = 0; i < argc; i += 1) {
              args.push(lines[2 + i * 2] ?? "");
            }
            const consumed = lines.slice(0, neededLines).join("\r\n").length + 2;
            buf = buf.subarray(consumed);
            const cmd = (args[0] || "").toUpperCase();
            if (cmd === "SUBSCRIBE" && args[1]) {
              let set = subscribers.get(args[1]);
              if (!set) {
                set = new Set();
                subscribers.set(args[1], set);
              }
              set.add(socket);
              socket.write(
                `*3\r\n${encodeBulk("subscribe")}${encodeBulk(args[1])}:1\r\n`
              );
            } else if (cmd === "PUBLISH" && args[1] && args[2]) {
              const set = subscribers.get(args[1]) ?? new Set();
              for (const sub of set) {
                if (!sub.destroyed) {
                  sub.write(
                    `*3\r\n${encodeBulk("message")}${encodeBulk(args[1])}${encodeBulk(args[2])}`
                  );
                }
              }
              socket.write(`:${set.size}\r\n`);
            }
          } else {
            break;
          }
        }
      });
      socket.on("close", () => {
        for (const set of subscribers.values()) set.delete(socket);
      });
    });

    await new Promise<void>((resolve) => redisServer.listen(0, "127.0.0.1", resolve));
    const redisAddr = redisServer.address();
    const redisPort = typeof redisAddr === "object" && redisAddr ? redisAddr.port : 6379;
    const redisUrl = `redis://127.0.0.1:${redisPort}`;

    const instanceA = await startRealtimeServer({
      port: 0,
      host: "127.0.0.1",
      enableAutoSimulator: false,
      redisUrl,
    });
    const instanceB = await startRealtimeServer({
      port: 0,
      host: "127.0.0.1",
      enableAutoSimulator: false,
      redisUrl,
    });

    try {
      const portA = (instanceA.server.address() as net.AddressInfo).port;
      const portB = (instanceB.server.address() as net.AddressInfo).port;
      const clientOnA = await openWsClient(`ws://127.0.0.1:${portA}/ws?matchId=demo&since=0`);
      const clientOnB = await openWsClient(`ws://127.0.0.1:${portB}/ws?matchId=demo&since=0`);

      await Promise.all([
        clientOnA.waitFor((evts) => evts.some((e) => e.type === "connected")),
        clientOnB.waitFor((evts) => evts.some((e) => e.type === "connected")),
      ]);

      // Small delay so SUBSCRIBE completes on Redis broker
      await new Promise((r) => setTimeout(r, 40));

      const ball7 = makeBall(7);
      instanceA.publishClusterEvent("demo", { type: "ball", seq: 7, ball: ball7 });

      await Promise.all([
        clientOnA.waitFor((evts) => evts.some((e) => e.type === "ball" && e.seq === 7)),
        clientOnB.waitFor((evts) => evts.some((e) => e.type === "ball" && e.seq === 7)),
      ]);

      // Ensure client on instance A received seq 7 once (no echo duplicate)
      const seq7OnA = clientOnA.events.filter((e) => e.type === "ball" && e.seq === 7);
      const seq7OnB = clientOnB.events.filter((e) => e.type === "ball" && e.seq === 7);
      expect(seq7OnA).toHaveLength(1);
      expect(seq7OnB).toHaveLength(1);

      clientOnA.ws.close();
      clientOnB.ws.close();
    } finally {
      await instanceA.stop();
      await instanceB.stop();
      await new Promise<void>((resolve) => redisServer.close(() => resolve()));
    }
  });
});
