import { DatabaseDialect } from "@/lib/db/adapter";

const SQLITE_PRAGMA_STATEMENTS: string[] = [
  `PRAGMA journal_mode = WAL;`,
  `PRAGMA busy_timeout = 5000;`,
  `PRAGMA foreign_keys = ON;`,
];

const SQLITE_DDL_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'FAN',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");`,
  `CREATE INDEX IF NOT EXISTS "User_email_idx" ON "User"("email");`,
  `CREATE TABLE IF NOT EXISTS "Match" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "teamA" TEXT NOT NULL,
    "teamB" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'LIVE',
    "currentInnings" INTEGER NOT NULL DEFAULT 1,
    "maxOvers" INTEGER NOT NULL DEFAULT 20,
    "targetScore" INTEGER,
    "lastSeq" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS "Ball" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matchId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "innings" INTEGER NOT NULL,
    "overNumber" INTEGER NOT NULL,
    "ballNumber" INTEGER NOT NULL,
    "runs" INTEGER NOT NULL,
    "batsmanRuns" INTEGER NOT NULL,
    "extras" INTEGER NOT NULL DEFAULT 0,
    "extraType" TEXT NOT NULL DEFAULT 'NONE',
    "isLegal" BOOLEAN NOT NULL DEFAULT true,
    "isWicket" BOOLEAN NOT NULL DEFAULT false,
    "wicketType" TEXT,
    "batsman" TEXT NOT NULL,
    "bowler" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Ball_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Ball_matchId_seq_key" ON "Ball"("matchId", "seq");`,
  `CREATE INDEX IF NOT EXISTS "Ball_matchId_seq_idx" ON "Ball"("matchId", "seq");`,
  `CREATE INDEX IF NOT EXISTS "Ball_matchId_innings_overNumber_idx" ON "Ball"("matchId", "innings", "overNumber");`,
  `CREATE TABLE IF NOT EXISTS "Prediction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "innings" INTEGER NOT NULL,
    "overNumber" INTEGER NOT NULL,
    "bucket" TEXT NOT NULL,
    "points" INTEGER,
    "isScored" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Prediction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Prediction_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Prediction_userId_matchId_innings_overNumber_key" ON "Prediction"("userId", "matchId", "innings", "overNumber");`,
  `CREATE INDEX IF NOT EXISTS "Prediction_matchId_innings_idx" ON "Prediction"("matchId", "innings");`,
  `CREATE INDEX IF NOT EXISTS "Prediction_matchId_innings_overNumber_idx" ON "Prediction"("matchId", "innings", "overNumber");`,
  `CREATE TABLE IF NOT EXISTS "ChatMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "moderationStatus" TEXT NOT NULL DEFAULT 'APPROVED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChatMessage_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
  `CREATE INDEX IF NOT EXISTS "ChatMessage_matchId_createdAt_idx" ON "ChatMessage"("matchId", "createdAt");`,
  `CREATE TABLE IF NOT EXISTS "Commentary" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matchId" TEXT NOT NULL,
    "ballSeq" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Commentary_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Commentary_matchId_ballSeq_key" ON "Commentary"("matchId", "ballSeq");`,
  `CREATE INDEX IF NOT EXISTS "Commentary_matchId_ballSeq_idx" ON "Commentary"("matchId", "ballSeq");`,
  `CREATE TABLE IF NOT EXISTS "InningsSummary" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matchId" TEXT NOT NULL,
    "innings" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "highlights" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InningsSummary_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "InningsSummary_matchId_innings_key" ON "InningsSummary"("matchId", "innings");`,
  `CREATE TABLE IF NOT EXISTS "SimulatorLease" (
    "matchId" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "isRunning" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" DATETIME NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SimulatorLease_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
];

let sqliteBootstrapPromise: Promise<void> | null = null;

export function ensureSqliteTablesExist(
  executeRaw: (sql: string) => Promise<unknown>,
  dialect: DatabaseDialect,
  queryRaw?: (sql: string) => Promise<unknown>
): Promise<void> {
  if (dialect !== "sqlite") {
    return Promise.resolve();
  }
  if (!sqliteBootstrapPromise) {
    sqliteBootstrapPromise = (async () => {
      for (const pragma of SQLITE_PRAGMA_STATEMENTS) {
        if (queryRaw) {
          await queryRaw(pragma);
        }
      }
      for (const stmt of SQLITE_DDL_STATEMENTS) {
        await executeRaw(stmt);
      }
    })().catch((err) => {
      sqliteBootstrapPromise = null;
      throw err;
    });
  }
  return sqliteBootstrapPromise;
}

export function resetSqliteBootstrapState(): void {
  sqliteBootstrapPromise = null;
}
