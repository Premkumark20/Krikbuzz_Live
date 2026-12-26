import { PrismaClient } from "@prisma/client";
import {
  createDatabaseAdapter,
  DatabaseDialect,
  detectDatabaseDialect,
} from "@/lib/db/adapter";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaDialect: DatabaseDialect | undefined;
};

function getOrCreateClient(): PrismaClient {
  const currentDialect = detectDatabaseDialect();
  if (globalForPrisma.prisma && globalForPrisma.prismaDialect === currentDialect) {
    return globalForPrisma.prisma;
  }

  const { client, dialect } = createDatabaseAdapter();
  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = client;
    globalForPrisma.prismaDialect = dialect;
  }
  return client;
}

export const prisma: PrismaClient = getOrCreateClient();

export function getDatabaseDialect(): DatabaseDialect {
  return globalForPrisma.prismaDialect ?? detectDatabaseDialect();
}
