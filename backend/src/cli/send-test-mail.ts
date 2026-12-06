import { pathToFileURL } from "node:url";
import { pino } from "pino";
import { loadEnv } from "../config/env.js";
import { MailDeliveryError, type Mailer } from "../domain/mail.js";
import { createSmtpMailer } from "../lib/smtp-mailer.js";
import { buildLoggerOptions } from "../lib/logger.js";

// Operator command to check the SMTP configuration (npm run mail:test -w backend -- --to ...).
// No HTTP route reaches it. Messages never echo the address or the SMTP server's answer.

const EXIT_OK = 0;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

const MESSAGES = {
  done: "E-mail de teste enviado.",
  failed: "Não foi possível enviar o e-mail de teste. Confira as variáveis SMTP_* e MAIL_FROM.",
  usage: "Uso: mail:test --to <e-mail>",
} as const;

// Only `--to <value>` or `--to=<value>`, exactly once. Anything else is a usage error.
export function parseToArgument(args: readonly string[]): string | null {
  const [first, second, ...rest] = args;
  if (first === undefined) return null;
  if (first.startsWith("--to=")) {
    const value = first.slice("--to=".length);
    return second === undefined && value !== "" ? value : null;
  }
  if (first === "--to" && second !== undefined && rest.length === 0 && !second.startsWith("--")) return second;
  return null;
}

export interface CliDeps {
  mailer: Mailer;
  stdout: Pick<NodeJS.WriteStream, "write">;
  stderr: Pick<NodeJS.WriteStream, "write">;
}

export async function runSendTestMail(args: readonly string[], deps: CliDeps): Promise<number> {
  const to = parseToArgument(args);
  if (to === null) {
    deps.stderr.write(`${MESSAGES.usage}\n`);
    return EXIT_USAGE;
  }
  try {
    await deps.mailer.send({
      to,
      subject: "Teste de e-mail do Gira",
      text: "Se você recebeu esta mensagem, o envio de e-mail do Gira está configurado.",
    });
    deps.stdout.write(`${MESSAGES.done}\n`);
    return EXIT_OK;
  } catch (error) {
    if (!(error instanceof MailDeliveryError)) throw error;
    deps.stderr.write(`${MESSAGES.failed}\n`);
    return EXIT_FAILED;
  }
}

async function main(): Promise<number> {
  let env;
  try {
    env = loadEnv();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "Invalid environment configuration"}\n`);
    return EXIT_FAILED;
  }
  const logger = pino(buildLoggerOptions(env));
  const mailer = createSmtpMailer(env, logger);
  return runSendTestMail(process.argv.slice(2), { mailer, stdout: process.stdout, stderr: process.stderr });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
