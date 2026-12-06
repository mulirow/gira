import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

export type { PrismaClient };

const MAX_CONNECTIONS = 10;
const CONNECTION_TIMEOUT_MS = 2000;

// A query (or a wait for a lock) never runs longer than this, and a transaction left idle
// releases its locks: a stuck request cannot hold a FOR UPDATE forever.
const DEFAULT_TIMEOUTS = {
  statementTimeoutMs: 10_000,
  queryTimeoutMs: 10_000,
  idleInTransactionTimeoutMs: 15_000,
};

export type DatabaseTimeouts = Partial<typeof DEFAULT_TIMEOUTS>;

export function createPrismaClient(databaseUrl: string, timeouts: DatabaseTimeouts = {}): PrismaClient {
  const limits = { ...DEFAULT_TIMEOUTS, ...timeouts };
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    max: MAX_CONNECTIONS,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    statement_timeout: limits.statementTimeoutMs,
    query_timeout: limits.queryTimeoutMs,
    idle_in_transaction_session_timeout: limits.idleInTransactionTimeoutMs,
  });
  return new PrismaClient({ adapter });
}
