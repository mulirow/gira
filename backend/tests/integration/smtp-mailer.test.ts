import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { MailDeliveryError } from "../../src/domain/mail.js";
import { createSmtpMailer, type MailLog } from "../../src/lib/smtp-mailer.js";
import { buildTestApp } from "./helpers.js";

// A disposable Mailpit (pinned tag): the only SMTP server any test talks to.
const MAILPIT_IMAGE = "axllent/mailpit:v1.34.1";
let container: StartedTestContainer;

beforeAll(async () => {
  container = await new GenericContainer(MAILPIT_IMAGE)
    .withExposedPorts(1025, 8025)
    .withWaitStrategy(Wait.forHttp("/livez", 8025))
    .start();
}, 120_000);

afterAll(async () => {
  await container?.stop();
});

const apiUrl = (path: string) => `http://${container.getHost()}:${container.getMappedPort(8025)}${path}`;

beforeEach(async () => {
  await fetch(apiUrl("/api/v1/messages"), { method: "DELETE" });
});

function capture() {
  const lines: string[] = [];
  const log: MailLog = {
    info: (fields, message) => lines.push(JSON.stringify({ ...fields, message })),
    warn: (fields, message) => lines.push(JSON.stringify({ ...fields, message })),
  };
  return { log, lines };
}

const smtpEnv = () =>
  ({
    NODE_ENV: "test",
    SMTP_HOST: container.getHost(),
    SMTP_PORT: container.getMappedPort(1025),
    SMTP_SECURE: false,
    SMTP_USER: "",
    SMTP_PASSWORD: "",
    MAIL_FROM: "Gira <nao-responda@gira.local>",
  }) as const;

async function inbox() {
  const res = await fetch(apiUrl("/api/v1/messages"));
  return (await res.json()) as { total: number; messages: { ID: string; Subject: string; To: { Address: string }[]; From: { Name: string; Address: string } }[] };
}

describe("createSmtpMailer with Mailpit", () => {
  it("delivers the message and returns the messageId, logging neither recipient, subject nor body", async () => {
    const { log, lines } = capture();
    const mailer = createSmtpMailer(smtpEnv(), log);
    const result = await mailer.send({ to: "destinatario.secreto@ufpe.br", subject: "Assunto secreto", text: "Corpo secreto" });

    expect(result.messageId).toMatch(/@/);
    const { total, messages } = await inbox();
    expect(total).toBe(1);
    expect(messages[0]).toMatchObject({
      Subject: "Assunto secreto",
      To: [{ Address: "destinatario.secreto@ufpe.br" }],
      From: { Name: "Gira", Address: "nao-responda@gira.local" },
    });
    const text = lines.join("");
    expect(JSON.parse(lines[0]!)).toMatchObject({ event: "mail.sent", messageId: result.messageId });
    for (const secret of ["destinatario.secreto", "Assunto secreto", "Corpo secreto"]) expect(text).not.toContain(secret);
  });

  it.each([
    "a@x.com, b@y.com",
    '"a@x.com"@y.com',
    "a@x.com\r\nBcc: c@z.com",
    "a@x.com;b@y.com",
  ])("refuses the recipient %j and Mailpit receives nothing", async (to) => {
    const mailer = createSmtpMailer(smtpEnv(), capture().log);
    await expect(mailer.send({ to, subject: "Assunto", text: "Corpo" })).rejects.toBeInstanceOf(MailDeliveryError);
    expect((await inbox()).total).toBe(0);
  });

  it("refuses a subject with a line break and Mailpit receives nothing", async () => {
    const mailer = createSmtpMailer(smtpEnv(), capture().log);
    await expect(mailer.send({ to: "a@ufpe.br", subject: "Oi\r\nBcc: c@z.com", text: "Corpo" })).rejects.toBeInstanceOf(MailDeliveryError);
    expect((await inbox()).total).toBe(0);
  });

  it("fails with a MailDeliveryError inside the timeout when the host is unreachable, logging only the code", async () => {
    const { log, lines } = capture();
    const mailer = createSmtpMailer({ ...smtpEnv(), SMTP_HOST: "127.0.0.1", SMTP_PORT: 1 }, log);
    const started = Date.now();
    const error = await mailer.send({ to: "ana.secreta@ufpe.br", subject: "Assunto secreto", text: "Corpo" }).catch((e: unknown) => e);
    expect(Date.now() - started).toBeLessThan(12_000);
    expect(error).toBeInstanceOf(MailDeliveryError);
    expect((error as MailDeliveryError).code).toMatch(/^[A-Z0-9_]+$/);
    expect(JSON.parse(lines[0]!)).toEqual({ event: "mail.failed", code: (error as MailDeliveryError).code, message: "mail.failed" });
    expect(lines.join("") + (error as Error).message).not.toMatch(/ana\.secreta|Assunto secreto/);
  });
});

describe("no mail route", () => {
  it("does not expose the mailer over HTTP", async () => {
    const app = buildTestApp();
    await app.ready();
    expect(app.printRoutes()).not.toMatch(/mail/i);
  });
});
