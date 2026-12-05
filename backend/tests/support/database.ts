import { inject } from "vitest";
import { createPrismaClient, type PrismaClient } from "../../src/repositories/prisma-client.js";

let client: PrismaClient | undefined;

// Always connects to the container created by global-setup (never DATABASE_URL from the environment).
export function getTestPrisma(): PrismaClient {
  client ??= createPrismaClient(inject("testDatabaseUrl"));
  return client;
}

export async function disconnectTestPrisma(): Promise<void> {
  await client?.$disconnect();
  client = undefined;
}

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

// Empties every table so tests do not depend on each other. Refuses to run on any
// database other than the disposable one created by global-setup.
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  const [current] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  if (current?.name !== inject("testDatabaseName")) {
    throw new Error("resetDatabase refused: connected database is not the disposable test database");
  }

  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;

  const list = tables.map((table) => quoteIdentifier(table.tablename)).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
}
