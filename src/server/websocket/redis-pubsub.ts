import net from "node:net";
import tls from "node:tls";
import { WebSocketServerEvent } from "@/types/cricket";

export interface RedisMatchEnvelope {
  originId: string;
  matchId: string;
  event: WebSocketServerEvent;
}

const DEFAULT_CHANNEL = "krikbuzz:match:events";

function encodeRespCommand(args: string[]): Buffer {
  const parts: string[] = [`*${args.length}\r\n`];
  for (const arg of args) {
    const byteLen = Buffer.byteLength(arg, "utf8");
    parts.push(`$${byteLen}\r\n${arg}\r\n`);
  }
  return Buffer.from(parts.join(""), "utf8");
}

function parseRespFrames(buffer: Buffer): {
  frames: unknown[];
  remainder: Buffer;
} {
  const frames: unknown[] = [];
  let offset = 0;

  const parseValue = (): { value: unknown; next: number } | null => {
    if (offset >= buffer.length) return null;
    const prefix = String.fromCharCode(buffer[offset]!);
    const lineEnd = buffer.indexOf("\r\n", offset);
    if (lineEnd === -1) return null;

    if (prefix === "+" || prefix === "-" || prefix === ":") {
      const payload = buffer.subarray(offset + 1, lineEnd).toString("utf8");
      const value = prefix === ":" ? Number(payload) : payload;
      return { value, next: lineEnd + 2 };
    }

    if (prefix === "$") {
      const len = Number(buffer.subarray(offset + 1, lineEnd).toString("utf8"));
      if (len === -1) {
        return { value: null, next: lineEnd + 2 };
      }
      const start = lineEnd + 2;
      const end = start + len;
      if (buffer.length < end + 2) return null;
      const value = buffer.subarray(start, end).toString("utf8");
      return { value, next: end + 2 };
    }

    if (prefix === "*") {
      const count = Number(buffer.subarray(offset + 1, lineEnd).toString("utf8"));
      if (count === -1) {
        return { value: null, next: lineEnd + 2 };
      }
      let cursor = lineEnd + 2;
      const items: unknown[] = [];
      for (let i = 0; i < count; i += 1) {
        offset = cursor;
        const parsed = parseValue();
        if (!parsed) return null;
        items.push(parsed.value);
        cursor = parsed.next;
      }
      return { value: items, next: cursor };
    }

    return { value: null, next: lineEnd + 2 };
  };

  while (offset < buffer.length) {
    const startOffset = offset;
    const parsed = parseValue();
    if (!parsed) {
      offset = startOffset;
      break;
    }
    frames.push(parsed.value);
    offset = parsed.next;
  }

  return {
    frames,
    remainder: buffer.subarray(offset),
  };
}

function connectRedisSocket(redisUrl: string): Promise<net.Socket> {
  const parsed = new URL(redisUrl);
  const useTls = parsed.protocol === "rediss:";
  const port = Number(parsed.port || (useTls ? 6380 : 6379));
  const host = parsed.hostname || "127.0.0.1";
  const password = parsed.password ? decodeURIComponent(parsed.password) : "";
  const username = parsed.username ? decodeURIComponent(parsed.username) : "";
  const dbSegment = parsed.pathname.replace(/^\//, "");
  const dbIndex = dbSegment ? Number(dbSegment) : 0;

  return new Promise((resolve, reject) => {
    const socket = useTls
      ? tls.connect({ host, port, servername: host })
      : net.createConnection({ host, port });

    const onError = (err: Error) => {
      socket.destroy();
      reject(err);
    };

    socket.once("error", onError);
    socket.once("connect", () => {
      socket.removeListener("error", onError);
      if (password) {
        const authArgs = username
          ? ["AUTH", username, password]
          : ["AUTH", password];
        socket.write(encodeRespCommand(authArgs));
      }
      if (Number.isInteger(dbIndex) && dbIndex > 0) {
        socket.write(encodeRespCommand(["SELECT", String(dbIndex)]));
      }
      resolve(socket);
    });
  });
}

export class RedisPubSubBridge {
  private readonly redisUrl: string;
  private readonly originId: string;
  private readonly channel: string;
  private readonly onRemoteEvent: (matchId: string, event: WebSocketServerEvent) => void;

  private pubSocket: net.Socket | null = null;
  private subSocket: net.Socket | null = null;
  private subBuffer: Buffer = Buffer.alloc(0);
  private closed = false;

  constructor(options: {
    redisUrl: string;
    originId: string;
    channel?: string;
    onRemoteEvent: (matchId: string, event: WebSocketServerEvent) => void;
  }) {
    this.redisUrl = options.redisUrl;
    this.originId = options.originId;
    this.channel = options.channel ?? DEFAULT_CHANNEL;
    this.onRemoteEvent = options.onRemoteEvent;
  }

  async connect(): Promise<void> {
    if (this.closed) return;
    const [pubSocket, subSocket] = await Promise.all([
      connectRedisSocket(this.redisUrl),
      connectRedisSocket(this.redisUrl),
    ]);

    this.pubSocket = pubSocket;
    this.subSocket = subSocket;

    pubSocket.on("error", () => {
      // Keep worker alive; Redis errors degrade gracefully to local fanout
    });
    subSocket.on("error", () => {
      // Non-fatal subscriber socket warning
    });

    subSocket.on("data", (chunk: Buffer) => {
      this.subBuffer = Buffer.concat([this.subBuffer, chunk]);
      const { frames, remainder } = parseRespFrames(this.subBuffer);
      this.subBuffer = Buffer.from(remainder);

      for (const frame of frames) {
        if (!Array.isArray(frame)) continue;
        if (frame[0] === "message" && typeof frame[2] === "string") {
          try {
            const envelope = JSON.parse(frame[2]) as RedisMatchEnvelope;
            if (envelope.originId !== this.originId && envelope.matchId && envelope.event) {
              this.onRemoteEvent(envelope.matchId, envelope.event);
            }
          } catch {
            // Ignore malformed messages
          }
        }
      }
    });

    subSocket.write(encodeRespCommand(["SUBSCRIBE", this.channel]));
  }

  publish(matchId: string, event: WebSocketServerEvent): void {
    if (this.closed || !this.pubSocket || this.pubSocket.destroyed) return;
    const payload: RedisMatchEnvelope = {
      originId: this.originId,
      matchId,
      event,
    };
    this.pubSocket.write(
      encodeRespCommand(["PUBLISH", this.channel, JSON.stringify(payload)])
    );
  }

  async close(): Promise<void> {
    this.closed = true;
    const closeSocket = (socket: net.Socket | null) =>
      new Promise<void>((resolve) => {
        if (!socket || socket.destroyed) {
          resolve();
          return;
        }
        socket.once("close", () => resolve());
        socket.end();
        setTimeout(() => {
          if (!socket.destroyed) socket.destroy();
          resolve();
        }, 250);
      });

    await Promise.all([closeSocket(this.pubSocket), closeSocket(this.subSocket)]);
    this.pubSocket = null;
    this.subSocket = null;
  }
}
