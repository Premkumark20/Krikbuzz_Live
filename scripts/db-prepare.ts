import "dotenv/config";
import { execSync } from "node:child_process";
import { resolveDatabaseUrl } from "@/config/env";
import { detectDatabaseDialect } from "@/lib/db/adapter";

export async function prepareDatabase(options?: { silent?: boolean }) {
  const dbUrl = resolveDatabaseUrl();
  const dialect = detectDatabaseDialect(dbUrl);

  if (dialect === "sqlite") {
    if (!options?.silent) {
      console.log(`[DB Prepare] Applying SQLite schema to ${dbUrl}...`);
    }
    execSync(
      "pnpm exec prisma db push --schema=prisma/schema.sqlite.prisma --skip-generate",
      {
        stdio: options?.silent ? "pipe" : "inherit",
        env: { ...process.env, DATABASE_URL: dbUrl },
      }
    );
    const { prisma } = await import("@/lib/db/prisma");
    await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;").catch(() => undefined);
    await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;").catch(() => undefined);
    return;
  }

  if (!options?.silent) {
    console.log("[DB Prepare] Applying PostgreSQL schema...");
  }
  execSync("pnpm exec prisma db push --schema=prisma/schema.prisma --skip-generate", {
    stdio: options?.silent ? "pipe" : "inherit",
    env: { ...process.env, DATABASE_URL: dbUrl },
  });
}

const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, "/").endsWith("scripts/db-prepare.ts");

if (isDirectRun) {
  prepareDatabase()
    .then(async () => {
      const { prisma } = await import("@/lib/db/prisma");
      await prisma.$disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("[DB Prepare] Failed:", err);
      const { prisma } = await import("@/lib/db/prisma");
      await prisma.$disconnect().catch(() => undefined);
      process.exit(1);
    });
}
