import { pino } from "pino";
import { buildApp } from "./app.js";
import { loadEnv, type Env } from "./config/env.js";
import { buildLoggerOptions } from "./lib/logger.js";
import { createSmtpMailer } from "./lib/smtp-mailer.js";
import { createPrismaClient } from "./repositories/prisma-client.js";

function loadEnvOrExit(): Env {
  try {
    return loadEnv();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "Invalid environment configuration"}\n`);
    process.exit(1);
  }
}

async function main() {
  const env = loadEnvOrExit();
  const prisma = createPrismaClient(env.DATABASE_URL);
  const mailer = createSmtpMailer(env, pino(buildLoggerOptions(env)));
  const app = buildApp(env, { prisma, mailer });

  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      app.log.info({ event: "shutdown", signal }, "shutting down");
      app
        .close()
        .then(() => prisma.$disconnect())
        .then(
          () => process.exit(0),
          () => process.exit(1),
        );
    });
  }

  try {
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    app.log.error({ err: error, event: "listen_failed" }, "failed to start");
    await prisma.$disconnect();
    process.exit(1);
  }
}

void main();
