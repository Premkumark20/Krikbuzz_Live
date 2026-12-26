import { WebSocket } from "ws";
import { prisma } from "@/lib/db/prisma";
import { getBallsSince } from "@/server/services/match-service";
import { WebSocketServerEvent } from "@/types/cricket";

interface SubscriberClient {
  ws: WebSocket;
  matchId: string;
  state: "replaying" | "live";
  highWaterSeq: number;
  buffer: WebSocketServerEvent[];
}

export class WebSocketMatchHub {
  private readonly rooms = new Map<string, Set<SubscriberClient>>();

  get totalClients(): number {
    let count = 0;
    for (const set of this.rooms.values()) {
      count += set.size;
    }
    return count;
  }

  getClientCount(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  async handleConnection(
    ws: WebSocket,
    matchId: string,
    sinceSeq: number
  ): Promise<void> {
    if (!matchId) {
      this.safeSend(ws, { type: "error", message: "matchId query parameter is required" });
      ws.close(4000, "matchId required");
      return;
    }

    const matchExists = await prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });

    if (!matchExists) {
      this.safeSend(ws, { type: "error", message: `Match "${matchId}" not found` });
      ws.close(4004, "Match not found");
      return;
    }

    const client: SubscriberClient = {
      ws,
      matchId,
      state: "replaying",
      highWaterSeq: sinceSeq,
      buffer: [],
    };

    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    room.add(client);

    ws.on("close", () => {
      this.removeClient(client);
    });

    ws.on("error", () => {
      this.removeClient(client);
    });

    ws.on("message", (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as { type?: string };
        if (parsed.type === "ping") {
          ws.send(JSON.stringify({ type: "pong" }));
        }
      } catch {
        // Ignore malformed client frames safely
      }
    });

    try {
      // Query DB AFTER registering subscriber in "replaying" state so live balls
      // arriving mid-query are buffered rather than lost!
      const missedBalls = await getBallsSince(matchId, sinceSeq);
      if (!missedBalls || ws.readyState !== WebSocket.OPEN) {
        this.removeClient(client);
        return;
      }

      for (const ball of missedBalls) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (ball.seq > client.highWaterSeq) {
          this.safeSend(ws, {
            type: "ball",
            seq: ball.seq,
            ball,
          });
          client.highWaterSeq = ball.seq;
        }
      }

      // Drain buffered live events in order, deduplicating anything already replayed
      for (const bufferedEvent of client.buffer) {
        if (ws.readyState !== WebSocket.OPEN) break;
        this.deliverEventToClient(client, bufferedEvent);
      }
      client.buffer = [];
      client.state = "live";

      this.safeSend(ws, {
        type: "connected",
        matchId,
        replayedCount: missedBalls.length,
        latestSeq: client.highWaterSeq,
      });
    } catch (err) {
      console.error("[WebSocketHub] Replay failed:", err instanceof Error ? err.message : err);
      this.safeSend(ws, { type: "error", message: "Replay failed" });
      ws.close(1011, "Replay error");
      this.removeClient(client);
    }
  }

  broadcast(matchId: string, event: WebSocketServerEvent): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        this.removeClient(client);
        continue;
      }
      if (client.state === "replaying") {
        client.buffer.push(event);
      } else {
        this.deliverEventToClient(client, event);
      }
    }
  }

  private deliverEventToClient(
    client: SubscriberClient,
    event: WebSocketServerEvent
  ): void {
    if (event.type === "ball") {
      if (event.seq <= client.highWaterSeq) {
        return;
      }
      client.highWaterSeq = event.seq;
    }
    this.safeSend(client.ws, event);
  }

  private safeSend(ws: WebSocket, payload: WebSocketServerEvent): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private removeClient(client: SubscriberClient): void {
    const room = this.rooms.get(client.matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      this.rooms.delete(client.matchId);
    }
  }
}
