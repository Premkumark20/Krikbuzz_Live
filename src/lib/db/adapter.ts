import { PrismaClient as PostgresPrismaClient } from "@prisma/client";
import { PrismaClient as SqlitePrismaClient } from "@/generated/sqlite-client";
import { resolveDatabaseUrl } from "@/config/env";
import { ensureSqliteTablesExist } from "@/lib/db/ensure-schema";

export type DatabaseDialect = "sqlite" | "postgresql";

export function detectDatabaseDialect(url?: string): DatabaseDialect {
  const effectiveUrl = (url ?? resolveDatabaseUrl()).toLowerCase();
  if (
    effectiveUrl.startsWith("postgres://") ||
    effectiveUrl.startsWith("postgresql://")
  ) {
    return "postgresql";
  }
  return "sqlite";
}

export function createDatabaseAdapter(url?: string): {
  client: PostgresPrismaClient;
  dialect: DatabaseDialect;
} {
  const effectiveUrl = url ?? resolveDatabaseUrl();
  const dialect = detectDatabaseDialect(effectiveUrl);

  const logLevels: Array<"error" | "warn"> =
    process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"];

  if (dialect === "postgresql") {
    const client = new PostgresPrismaClient({
      datasources: { db: { url: effectiveUrl } },
      log: logLevels,
    });
    return { client, dialect };
  }

  const sqliteClient = new SqlitePrismaClient({
    ...(effectiveUrl ? { datasources: { db: { url: effectiveUrl } } } : {}),
    log: logLevels,
  });

  // Auto-create SQLite database file, tables, indexes, and WAL mode if missing
  if (effectiveUrl) {
    void ensureSqliteTablesExist(
      (sql) => sqliteClient.$executeRawUnsafe(sql),
      "sqlite",
      (sql) => sqliteClient.$queryRawUnsafe(sql)
    ).catch(() => undefined);
  }

  return {
    client: sqliteClient as unknown as PostgresPrismaClient,
    dialect,
  };
}

export function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

export function serializeHighlightsForDb(
  highlights: string[],
  dialect: DatabaseDialect = detectDatabaseDialect()
): string | string[] {
  return dialect === "sqlite" ? JSON.stringify(highlights) : highlights;
}

export function parseHighlightsFromDb(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item));
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item));
      }
    } catch {
      return raw ? [raw] : [];
    }
  }
  return [];
}
