import { pathToFileURL } from "node:url";
import { pino, type Logger } from "pino";
import { loadEnv } from "../config/env.js";
import { buildLoggerOptions } from "../lib/logger.js";
import { createAdminBootstrapRepository } from "../repositories/admin-bootstrap-repository.js";
import { createPrismaClient, type PrismaClient } from "../repositories/prisma-client.js";
import { bootstrapFirstAdmin } from "../services/admin-bootstrap-service.js";

// Composition root for the one-time "first administrator" command. Run from a shell on the server
// (npm run admin:bootstrap -w backend -- --email ...); it is not reachable over HTTP.

const EXIT_OK = 0;
const EXIT_REFUSED = 1;
const EXIT_USAGE = 2;

const MESSAGES = {
  done: "Administrador definido.",
  ALREADY_DONE: "O primeiro administrador já foi definido; novos admins são concedidos por um admin.",
  USER_NOT_FOUND: "Usuário não encontrado: entre uma vez no Gira com esta conta e rode de novo.",
  NOT_INSTITUTIONAL: "Use um e-mail @ufpe.br ou @cin.ufpe.br.",
  usage: "Uso: admin:bootstrap --email <e-mail institucional>",
  unexpected: "Não foi possível definir o administrador. Veja o log do comando.",
} as const;

// Only `--email <value>` or `--email=<value>`, exactly once. Anything else is a usage error.
export function parseEmailArgument(args: readonly string[]): string | null {
  const [first, second, ...rest] = args;
  if (first === undefined) return null;
  if (first.startsWith("--email=")) {
    const value = first.slice("--email=".length);
    return second === undefined && value !== "" ? value : null;
  }
  if (first === "--email" && second !== undefined && rest.length === 0 && !second.startsWith("--")) return second;
  return null;
}

export interface CliDeps {
  prisma: PrismaClient;
  logger: Pick<Logger, "info" | "warn" | "error">;
  stdout: Pick<NodeJS.WriteStream, "write">;
  stderr: Pick<NodeJS.WriteStream, "write">;
}

// Logs and messages never carry the e-mail: the query (and Prisma errors) may echo it.
export async function runBootstrapAdmin(args: readonly string[], deps: CliDeps): Promise<number> {
  const email = parseEmailArgument(args);
  if (email === null) {
    deps.stderr.write(`${MESSAGES.usage}\n`);
    return EXIT_USAGE;
  }

  try {
    const outcome = await bootstrapFirstAdmin({ admins: createAdminBootstrapRepository(deps.prisma) }, email);
    if (outcome.ok) {
      deps.logger.info({ event: "admin.bootstrapped", userId: outcome.value.userId }, "admin.bootstrapped");
      deps.stdout.write(`${MESSAGES.done}\n`);
      return EXIT_OK;
    }
    deps.logger.warn({ event: "admin.bootstrap_refused", reason: outcome.reason }, "admin.bootstrap_refused");
    deps.stderr.write(`${MESSAGES[outcome.reason]}\n`);
    return EXIT_REFUSED;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    deps.logger.error(
      { event: "admin.bootstrap_failed", errorName: error instanceof Error ? error.name : "unknown", errorCode: code },
      "admin.bootstrap_failed",
    );
    deps.stderr.write(`${MESSAGES.unexpected}\n`);
    return EXIT_REFUSED;
  }
}

async function main(): Promise<number> {
  let env;
  try {
    env = loadEnv();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "Invalid environment configuration"}\n`);
    return EXIT_REFUSED;
  }
  const prisma = createPrismaClient(env.DATABASE_URL);
  try {
    const logger = pino(buildLoggerOptions(env));
    return await runBootstrapAdmin(process.argv.slice(2), { prisma, logger, stdout: process.stdout, stderr: process.stderr });
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
