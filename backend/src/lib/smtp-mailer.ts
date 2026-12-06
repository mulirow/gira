import nodemailer, { type Transporter } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport/index.js";
import { z } from "zod";
import type { Env } from "../config/env.js";
import { isMailAddress, MailDeliveryError, parseMailbox, type Mailer, type MailMessage } from "../domain/mail.js";

type SmtpEnv = Pick<Env, "NODE_ENV" | "SMTP_HOST" | "SMTP_PORT" | "SMTP_SECURE" | "SMTP_USER" | "SMTP_PASSWORD" | "MAIL_FROM">;

// Only ids and short codes: never the recipient, subject, body, credentials or the server's response.
export interface MailLog {
  info(fields: object, message: string): void;
  warn(fields: object, message: string): void;
}

const NO_CONTROL = /^[^\p{Cc}\p{Cf}]*$/u;
// The recipient is one plain address: nothing that nodemailer's address parser could split or reinterpret.
const messageSchema = z.object({
  to: z.string().refine(isMailAddress),
  subject: z.string().min(1).max(200).regex(NO_CONTROL),
  text: z.string().min(1).max(100_000),
});

const CONNECTION_TIMEOUT_MS = 5000;
const GREETING_TIMEOUT_MS = 5000;
const SOCKET_TIMEOUT_MS = 10_000;

// TLS: implicit (SMTP_SECURE) or STARTTLS that must succeed in production. Never ignoreTLS, never an
// unverified certificate. Outside production (Mailpit) STARTTLS stays opportunistic.
export function buildTransportOptions(env: SmtpEnv): SMTPTransport.Options {
  return {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    requireTLS: !env.SMTP_SECURE && env.NODE_ENV === "production",
    tls: { minVersion: "TLSv1.2" },
    ...(env.SMTP_USER === "" ? {} : { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } }),
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: GREETING_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
    pool: false,
    // The transport logger and debug print the AUTH exchange and every RCPT TO.
    logger: false,
    debug: false,
  };
}

function shortCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? code : "UNKNOWN";
}

export function createSmtpMailer(
  env: SmtpEnv,
  log: MailLog,
  createTransport: (options: SMTPTransport.Options) => Pick<Transporter, "sendMail"> = nodemailer.createTransport,
): Mailer {
  const from = parseMailbox(env.MAIL_FROM);
  if (!from) throw new Error("Invalid environment configuration: MAIL_FROM");
  const transport = createTransport(buildTransportOptions(env));

  return {
    async send(message: MailMessage) {
      const parsed = messageSchema.safeParse(message);
      if (!parsed.success) {
        // Refused before any connection: nothing about the message goes to the log.
        log.warn({ event: "mail.failed", code: "INVALID_MESSAGE" }, "mail.failed");
        throw new MailDeliveryError("INVALID_MESSAGE");
      }
      try {
        // `to` is an object, never a string: a string is parsed again and could become several recipients.
        const info = await transport.sendMail({
          from,
          to: { name: "", address: parsed.data.to },
          subject: parsed.data.subject,
          text: parsed.data.text,
        });
        log.info({ event: "mail.sent", messageId: info.messageId }, "mail.sent");
        return { messageId: info.messageId };
      } catch (error) {
        const code = shortCode(error);
        log.warn({ event: "mail.failed", code }, "mail.failed");
        throw new MailDeliveryError(code);
      }
    },
  };
}
