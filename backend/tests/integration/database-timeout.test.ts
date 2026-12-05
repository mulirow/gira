import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";
import { createPrismaClient } from "../../src/repositories/prisma-client.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { createCoordination } from "../support/factories.js";

const prisma = getTestPrisma();
const url = inject("testDatabaseUrl");

beforeEach(() => resetDatabase(prisma));
afterAll(disconnectTestPrisma);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function elapsed(action: Promise<unknown>) {
  const started = Date.now();
  const error = await action.then(
    () => undefined,
    (e: unknown) => e,
  );
  return { error, ms: Date.now() - started };
}

describe("database timeouts", () => {
  it("configures 10 s statement/query timeouts and a 15 s idle-in-transaction timeout by default", async () => {
    const client = createPrismaClient(url);
    try {
      const [statement] = await client.$queryRaw<{ statement_timeout: string }[]>`SHOW statement_timeout`;
      const [idle] = await client.$queryRaw<{ idle_in_transaction_session_timeout: string }[]>`SHOW idle_in_transaction_session_timeout`;
      expect(statement?.statement_timeout).toBe("10s");
      expect(idle?.idle_in_transaction_session_timeout).toBe("15s");
    } finally {
      await client.$disconnect();
    }
  });

  it("cancels a query that runs longer than the limit (pg_sleep)", async () => {
    const client = createPrismaClient(url, { statementTimeoutMs: 500, queryTimeoutMs: 5000 });
    try {
      const { error, ms } = await elapsed(Promise.resolve(client.$queryRaw`SELECT pg_sleep(5)`));
      expect(error).toBeDefined();
      expect(ms).toBeLessThan(3000);
    } finally {
      await client.$disconnect();
    }
  });

  it("also times out when waiting for a row lock held by another connection (FOR UPDATE)", async () => {
    const coordination = await createCoordination(prisma);
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Coordination" WHERE id = ${coordination.id} FOR UPDATE`;
        locked();
        await released;
      },
      { timeout: 15_000 },
    );
    await lockTaken;

    const client = createPrismaClient(url, { statementTimeoutMs: 500, queryTimeoutMs: 5000 });
    try {
      const { error, ms } = await elapsed(
        client.$transaction((tx) => tx.$queryRaw`SELECT id FROM "Coordination" WHERE id = ${coordination.id} FOR UPDATE`),
      );
      expect(error).toBeDefined();
      expect(ms).toBeLessThan(3000);
    } finally {
      release();
      await holder;
      await client.$disconnect();
    }
  });

  it("ends a transaction left idle, releasing its locks", async () => {
    const coordination = await createCoordination(prisma);
    const client = createPrismaClient(url, { idleInTransactionTimeoutMs: 500 });
    try {
      const { error } = await elapsed(
        client.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Coordination" WHERE id = ${coordination.id} FOR UPDATE`;
            await sleep(1500);
            await tx.$queryRaw`SELECT 1`;
          },
          { timeout: 10_000 },
        ),
      );
      expect(error).toBeDefined();

      // The lock is gone: another connection can take it right away.
      const { error: lockError } = await elapsed(
        prisma.$transaction((tx) => tx.$queryRaw`SELECT id FROM "Coordination" WHERE id = ${coordination.id} FOR UPDATE NOWAIT`),
      );
      expect(lockError).toBeUndefined();
    } finally {
      await client.$disconnect();
    }
  });
});
