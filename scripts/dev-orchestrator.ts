import "dotenv/config";
import { spawn, ChildProcess, execSync } from "node:child_process";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { getServerEnv, isGeminiConfigured, resolveDatabaseUrl } from "@/config/env";
import { detectDatabaseDialect } from "@/lib/db/adapter";
import { prepareDatabase } from "./db-prepare";

const NEXT_PORT = 3000;

function detectLanIPv4(): string {
  const interfaces = os.networkInterfaces();
  const candidates: Array<{ name: string; address: string; priority: number }> = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family !== "IPv4" || info.internal) continue;
      if (info.address.startsWith("169.254.")) continue;

      const lower = name.toLowerCase();
      let priority = 10;
      if (lower.includes("wi-fi") || lower.includes("wifi") || lower.includes("wlan")) {
        priority = 1;
      } else if (lower.includes("ethernet")) {
        priority = 2;
      } else if (
        lower.includes("vethernet") ||
        lower.includes("wsl") ||
        lower.includes("docker") ||
        lower.includes("virtual") ||
        lower.includes("vmware")
      ) {
        priority = 50;
      }
      candidates.push({ name, address: info.address, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0]?.address ?? "127.0.0.1";
}

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once("error", () => resolve(false))
      .once("listening", () => {
        tester.close(() => resolve(true));
      })
      .listen(port, "0.0.0.0");
  });
}

async function waitForHttpReady(url: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return true;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

function prefixStream(
  stream: NodeJS.ReadableStream | null,
  prefix: string,
  target: NodeJS.WriteStream
): void {
  if (!stream) return;
  let buffer = "";
  stream.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf-8");
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim().length > 0) {
        target.write(`${prefix} ${line}\n`);
      }
    }
  });
}

function killProcessTree(child: ChildProcess | null): void {
  if (!child || child.pid === undefined || child.killed) return;
  if (process.platform === "win32") {
    try {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: "ignore" });
    } catch {
      child.kill("SIGKILL");
    }
  } else {
    child.kill("SIGTERM");
  }
}

async function main() {
  const env = getServerEnv();
  const dbUrl = resolveDatabaseUrl();
  const dbDialect = detectDatabaseDialect(dbUrl);
  const wsPort = env.wsPort;
  const hostRequested = process.argv.includes("--host");
  const lanIp = detectLanIPv4();

  // Auto-prepare local SQLite3 database if needed, then verify connectivity
  let dbStatus = "DISCONNECTED";
  if (dbDialect === "sqlite") {
    await prepareDatabase({ silent: true });
  }
  const { prisma } = await import("@/lib/db/prisma");
  const { ensureDemoMatch } = await import("@/server/services/match-service");
  try {
    await prisma.$queryRaw`SELECT 1`;
    await ensureDemoMatch();
    dbStatus = `CONNECTED (${dbDialect.toUpperCase()})`;
  } catch (err) {
    console.error(
      "[Orchestrator] Database connection failed:",
      err instanceof Error ? err.message : err
    );
    console.error(
      "[Orchestrator] Verify DATABASE_URL in .env and run `pnpm db:push`."
    );
    process.exit(1);
  }

  // Prevent port conflicts and duplicate workers
  const [nextFree, wsFree] = await Promise.all([
    isPortAvailable(NEXT_PORT),
    isPortAvailable(wsPort),
  ]);

  if (!nextFree) {
    console.error(
      `[Orchestrator] Port ${NEXT_PORT} is already in use. Stop the existing server before running \`pnpm run dev --host\`.`
    );
    process.exit(1);
  }
  if (!wsFree) {
    console.error(
      `[Orchestrator] WebSocket port ${wsPort} is already in use. Stop the existing worker before running \`pnpm run dev --host\`.`
    );
    process.exit(1);
  }

  const rootDir = process.cwd();
  const tsxCli = path.join(rootDir, "node_modules", "tsx", "dist", "cli.mjs");
  const nextCli = path.join(rootDir, "node_modules", "next", "dist", "bin", "next");
  const { PORT: _ignoredPort, ...baseEnv } = process.env;
  const childEnv: NodeJS.ProcessEnv = {
    ...baseEnv,
    DATABASE_URL: dbUrl,
    WS_PORT: String(wsPort),
    NEXT_PUBLIC_WS_PORT: String(wsPort),
    REALTIME_INTERNAL_URL: `http://127.0.0.1:${wsPort}`,
  };

  let realtimeProc: ChildProcess | null = null;
  let nextProc: ChildProcess | null = null;
  let shuttingDown = false;

  const cleanup = async (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log("\n[Orchestrator] Stopping all Krikbuzz Live services...");
    killProcessTree(nextProc);
    killProcessTree(realtimeProc);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(exitCode);
  };

  process.on("SIGINT", () => void cleanup(0));
  process.on("SIGTERM", () => void cleanup(0));

  // 1. Start Realtime WebSocket + Simulator + AI Commentary Worker
  realtimeProc = spawn(process.execPath, [tsxCli, "src/server/realtime-server.ts"], {
    cwd: rootDir,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });

  prefixStream(realtimeProc.stdout, "[realtime]", process.stdout);
  prefixStream(realtimeProc.stderr, "[realtime]", process.stderr);

  realtimeProc.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`[Orchestrator] Realtime service exited unexpectedly (code ${code}).`);
      void cleanup(1);
    }
  });

  const wsReady = await waitForHttpReady(`http://127.0.0.1:${wsPort}/health`, 20_000);
  if (!wsReady) {
    console.error("[Orchestrator] Realtime WebSocket/Simulator worker failed to become ready.");
    await cleanup(1);
    return;
  }

  // 2. Start Next.js Frontend + API server bound to 0.0.0.0
  nextProc = spawn(
    process.execPath,
    [nextCli, "dev", "-H", "0.0.0.0", "-p", String(NEXT_PORT)],
    {
      cwd: rootDir,
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  prefixStream(nextProc.stdout, "[nextjs]  ", process.stdout);
  prefixStream(nextProc.stderr, "[nextjs]  ", process.stderr);

  nextProc.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`[Orchestrator] Next.js server exited unexpectedly (code ${code}).`);
      void cleanup(1);
    }
  });

  const nextReady = await waitForHttpReady(
    `http://127.0.0.1:${NEXT_PORT}/api/health`,
    45_000
  );
  if (!nextReady) {
    console.error("[Orchestrator] Next.js server failed to respond on /api/health.");
    await cleanup(1);
    return;
  }

  const aiStatus = isGeminiConfigured()
    ? "CONFIGURED"
    : "FALLBACK (set GEMINI_API_KEY in .env)";

  console.log(`
================================================
          KRIKBUZZ LIVE
       DEVELOPMENT ENVIRONMENT
================================================

Frontend:     RUNNING
API:          RUNNING
WebSocket:    RUNNING
Simulator:    RUNNING
Database:     ${dbStatus}
AI:           ${aiStatus}
Host Mode:    ${hostRequested ? "LAN (0.0.0.0)" : "0.0.0.0"}

Local:
http://localhost:${NEXT_PORT}

Network:
http://${lanIp}:${NEXT_PORT}

WebSocket:
ws://${lanIp}:${wsPort}/ws

All services started successfully.

Press Ctrl+C to stop all services.
================================================
`);
}

main().catch((err) => {
  console.error("[Orchestrator] Fatal error:", err);
  process.exit(1);
});
