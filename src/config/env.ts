import "dotenv/config";
import path from "node:path";

export interface ServerEnv {
  databaseUrl: string;
  jwtSecret: string;
  geminiApiKey: string;
  geminiModel: string;
  appUrl: string;
  wsPort: number;
  realtimeInternalUrl: string;
  simulatorSecret: string;
  redisUrl: string;
  isProduction: boolean;
}

let cachedEnv: ServerEnv | null = null;

function normalizeSqliteUrl(url: string): string {
  if (!url.toLowerCase().startsWith("file:")) {
    return url;
  }
  const rawPath = url.slice(5);
  if (rawPath === ":memory:" || path.isAbsolute(rawPath)) {
    return url;
  }
  const absPath = path.resolve(process.cwd(), rawPath).replace(/\\/g, "/");
  return `file:${absPath}`;
}

export function resolveDatabaseUrl(): string {
  const configured =
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    "";

  if (configured) {
    const normalized = normalizeSqliteUrl(configured);
    process.env.DATABASE_URL = normalized;
    return normalized;
  }

  const isProduction = process.env.NODE_ENV === "production";
  if (!isProduction) {
    const fallback = normalizeSqliteUrl(
      process.env.NODE_ENV === "test"
        ? "file:./prisma/test.db"
        : "file:./prisma/dev.db"
    );
    process.env.DATABASE_URL = fallback;
    return fallback;
  }

  return "";
}

export function getServerEnv(): ServerEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const isProduction = process.env.NODE_ENV === "production";
  const databaseUrl = resolveDatabaseUrl();
  const jwtSecret =
    process.env.JWT_SECRET?.trim() ||
    (isProduction ? "" : "dev-only-krikbuzz-jwt-secret-change-in-prod");
  const simulatorSecret =
    process.env.SIMULATOR_SECRET?.trim() ||
    (isProduction ? "" : "dev-only-krikbuzz-simulator-secret");

  if (!databaseUrl && process.env.NODE_ENV !== "test") {
    throw new Error(
      "DATABASE_URL is not configured. Set DATABASE_URL (Neon PostgreSQL in production or file:./prisma/dev.db locally)."
    );
  }

  if (!jwtSecret) {
    throw new Error("JWT_SECRET must be set in production.");
  }

  if (!simulatorSecret) {
    throw new Error("SIMULATOR_SECRET must be set in production.");
  }

  const wsPort = Number(
    process.env.WS_PORT || process.env.NEXT_PUBLIC_WS_PORT || "3001"
  );

  cachedEnv = {
    databaseUrl,
    jwtSecret,
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? "",
    geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
    appUrl: process.env.APP_URL?.trim() || "http://localhost:3000",
    wsPort: Number.isFinite(wsPort) && wsPort > 0 ? wsPort : 3001,
    realtimeInternalUrl:
      process.env.REALTIME_INTERNAL_URL?.trim() ||
      `http://127.0.0.1:${Number.isFinite(wsPort) && wsPort > 0 ? wsPort : 3001}`,
    simulatorSecret,
    redisUrl: process.env.REDIS_URL?.trim() ?? "",
    isProduction,
  };

  return cachedEnv;
}

export function resetServerEnvCache(): void {
  cachedEnv = null;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}
