import "dotenv/config";
import { execSync } from "node:child_process";
import next from "next";
import { getServerEnv, resolveDatabaseUrl } from "@/config/env";
import { detectDatabaseDialect } from "@/lib/db/adapter";
import { prisma } from "@/lib/db/prisma";
import { ensureDemoMatch } from "@/server/services/match-service";
import { startRealtimeServer } from "@/server/realtime-server";

async function prepareRuntimeDatabase(): Promise<void> {
  const dbUrl = resolveDatabaseUrl();
  const dialect = detectDatabaseDialect(dbUrl);

  if (dialect === "postgresql") {
    const unpooledUrl =
      process.env.DATABASE_URL_UNPOOLED?.trim() ||
      process.env.POSTGRES_URL_NON_POOLING?.trim() ||
      dbUrl;
    console.log("[Unified] Applying PostgreSQL migrations idempotently...");
    execSync("pnpm exec prisma migrate deploy --schema=prisma/schema.prisma", {
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: unpooledUrl },
    });
  } else {
    const { ensureSqliteTablesExist } = await import("@/lib/db/ensure-schema");
    await ensureSqliteTablesExist(
      (sql) => prisma.$executeRawUnsafe(sql),
      "sqlite",
      (sql) => prisma.$queryRawUnsafe(sql)
    );
  }

  await ensureDemoMatch();
}

async function main() {
  const env = getServerEnv();
  const host = "0.0.0.0";
  const envPort = Number(process.env.PORT);
  const port = Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
  const dev = process.env.NODE_ENV !== "production";

  // Ensure internal HTTP bridge targets this unified server if needed
  if (!process.env.REALTIME_INTERNAL_URL) {
    process.env.REALTIME_INTERNAL_URL = `http://127.0.0.1:${port}`;
  }

  await prepareRuntimeDatabase();

  const app = next({ dev, hostname: host, port });
  const handle = app.getRequestHandler();
  await app.prepare();

  const runtime = await startRealtimeServer({
    port,
    host,
    enableAutoSimulator: true,
    redisUrl: env.redisUrl,
    requestHandler: (req, res) => {
      void handle(req, res);
    },
  });

  console.log(
    `[Unified] Krikbuzz Live ready on http://${host}:${runtime.port} (HTTP + /api/* + /ws + 2.5s simulator)`
  );

  const shutdown = async () => {
    console.log("[Unified] Shutting down...");
    await runtime.stop();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((err) => {
  console.error("[Unified] Startup failed:", err);
  process.exit(1);
});
