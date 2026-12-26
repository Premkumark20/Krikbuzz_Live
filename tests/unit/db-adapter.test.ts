import { describe, expect, it } from "vitest";
import {
  detectDatabaseDialect,
  isUniqueConstraintError,
  parseHighlightsFromDb,
  serializeHighlightsForDb,
} from "@/lib/db/adapter";
import {
  ensureSqliteTablesExist,
  resetSqliteBootstrapState,
} from "@/lib/db/ensure-schema";

describe("Database Adapter & Dialect Switching", () => {
  it("detects sqlite vs postgresql purely from connection string configuration", () => {
    expect(detectDatabaseDialect("file:./prisma/dev.db")).toBe("sqlite");
    expect(detectDatabaseDialect("file:C:/temp/test.db")).toBe("sqlite");
    expect(
      detectDatabaseDialect("postgresql://user:pass@ep-cool.neon.tech/neondb?sslmode=require")
    ).toBe("postgresql");
    expect(detectDatabaseDialect("postgres://user:pass@localhost:5432/db")).toBe(
      "postgresql"
    );
  });

  it("serializes and parses highlights consistently across SQLite and PostgreSQL", () => {
    const sample = ["Highlight 1", "Highlight 2", "Highlight 3"];

    const sqliteVal = serializeHighlightsForDb(sample, "sqlite");
    expect(typeof sqliteVal).toBe("string");
    expect(parseHighlightsFromDb(sqliteVal)).toEqual(sample);

    const pgVal = serializeHighlightsForDb(sample, "postgresql");
    expect(Array.isArray(pgVal)).toBe(true);
    expect(parseHighlightsFromDb(pgVal)).toEqual(sample);
  });

  it("recognizes Prisma P2002 unique constraint errors across dialects", () => {
    expect(isUniqueConstraintError({ code: "P2002" })).toBe(true);
    expect(isUniqueConstraintError({ code: "P2025" })).toBe(false);
    expect(isUniqueConstraintError(new Error("generic"))).toBe(false);
  });

  it("auto-creates SQLite tables idempotently and skips DDL for PostgreSQL", async () => {
    resetSqliteBootstrapState();
    const statements: string[] = [];

    await ensureSqliteTablesExist(async (sql) => {
      statements.push(sql);
    }, "postgresql");
    expect(statements).toHaveLength(0);

    await ensureSqliteTablesExist(async (sql) => {
      statements.push(sql);
    }, "sqlite");
    expect(statements.some((s) => s.includes('CREATE TABLE IF NOT EXISTS "User"'))).toBe(true);
    expect(statements.some((s) => s.includes('CREATE TABLE IF NOT EXISTS "Match"'))).toBe(true);
    expect(statements.some((s) => s.includes('CREATE TABLE IF NOT EXISTS "Ball"'))).toBe(true);

    const firstCount = statements.length;
    await ensureSqliteTablesExist(async (sql) => {
      statements.push(sql);
    }, "sqlite");
    // Cached promise ensures DDL runs only once per process
    expect(statements).toHaveLength(firstCount);
  });
});
