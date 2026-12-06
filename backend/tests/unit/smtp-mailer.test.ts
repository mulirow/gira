import { describe, expect, it, vi } from "vitest";
import { MailDeliveryError, parseMailbox } from "../../src/domain/mail.js";
import { buildTransportOptions, createSmtpMailer } from "../../src/lib/smtp-mailer.js";
import { parseToArgument, runSendTestMail } from "../../src/cli/send-test-mail.js";

const env = {
  NODE_ENV: "development",
  SMTP_HOST: "localhost",
  SMTP_PORT: 1025,
  SMTP_SECURE: false,
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  MAIL_FROM: "Gira <nao-responda@gira.local>",
} as const;
const production = { ...env, NODE_ENV: "production", SMTP_HOST: "smtp.ufpe.br", SMTP_USER: "usuario-smtp", SMTP_PASSWORD: "SENHA_SMTP_SENTINELA" } as const;

function fakes(sendMail = vi.fn<(message: object) => Promise<{ messageId: string }>>(async () => ({ messageId: "<abc@gira.local>" }))) {
  const log = { info: vi.fn(), warn: vi.fn() };
  const createTransport = vi.fn(() => ({ sendMail }));
  return { log, sendMail, createTransport, mailer: createSmtpMailer(env, log, createTransport as never) };
}
const message = { to: "ana@ufpe.br", subject: "Assunto", text: "Corpo" };

describe("buildTransportOptions", () => {
  it("development: opportunistic STARTTLS, no auth when user and password are empty", () => {
    const options = buildTransportOptions(env);
    expect(options).toMatchObject({ host: "localhost", port: 1025, secure: false, requireTLS: false, pool: false });
    expect(options).not.toHaveProperty("auth");
  });

  it("production on STARTTLS requires TLS", () => {
    expect(buildTransportOptions(production)).toMatchObject({ secure: false, requireTLS: true, auth: { user: "usuario-smtp", pass: "SENHA_SMTP_SENTINELA" } });
  });

  it("implicit TLS uses secure", () => {
    expect(buildTransportOptions({ ...production, SMTP_SECURE: true, SMTP_PORT: 465 })).toMatchObject({ secure: true, requireTLS: false });
  });

  it.each([env, production, { ...production, SMTP_SECURE: true }])("never weakens TLS and never logs or debugs (%#)", (config) => {
    const options = buildTransportOptions(config);
    expect(options.tls).toEqual({ minVersion: "TLSv1.2" });
    expect(options).not.toHaveProperty("ignoreTLS");
    expect(options.logger).toBe(false);
    expect(options.debug).toBe(false);
    expect(options).toMatchObject({ connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10_000 });
  });
});

describe("createSmtpMailer", () => {
  it("sends with a fixed sender, the recipient as an object and only { subject, text }", async () => {
    const { mailer, sendMail, log } = fakes();
    await expect(mailer.send(message)).resolves.toEqual({ messageId: "<abc@gira.local>" });
    expect(sendMail).toHaveBeenCalledWith({
      from: { name: "Gira", address: "nao-responda@gira.local" },
      to: { name: "", address: "ana@ufpe.br" },
      subject: "Assunto",
      text: "Corpo",
    });
    expect(log.info).toHaveBeenCalledWith({ event: "mail.sent", messageId: "<abc@gira.local>" }, "mail.sent");
  });

  it("ignores any extra field a caller tries to pass (headers, cc, bcc)", async () => {
    const { mailer, sendMail } = fakes();
    await mailer.send({ ...message, bcc: "x@y.com", headers: { "X-A": "1" }, cc: "z@y.com" } as never);
    expect(Object.keys(sendMail.mock.calls[0]![0]).sort()).toEqual(["from", "subject", "text", "to"]);
  });

  it.each([
    "a@x.com, b@y.com",
    "a@x.com;b@y.com",
    '"a@x.com"@y.com',
    "a@x.com\r\nBcc: c@z.com",
    "a@x.com\nBcc: c@z.com",
    "Nome <a@x.com>",
    "a@x.com b@y.com",
    "a@x.com\u0000",
    "a@x.com​",
    "sem-arroba",
    "a@b@c.com",
    "",
    `${"a".repeat(250)}@x.com`,
  ])("refuses the recipient %j before connecting", async (to) => {
    const { mailer, sendMail, log } = fakes();
    await expect(mailer.send({ ...message, to })).rejects.toMatchObject({ code: "INVALID_MESSAGE" });
    expect(sendMail).not.toHaveBeenCalled();
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain("x.com");
  });

  it.each(["Linha 1\r\nBcc: c@z.com", "Linha\nquebrada", "a\u0000b", "a​b", "", "x".repeat(201)])(
    "refuses the subject %j before connecting",
    async (subject) => {
      const { mailer, sendMail } = fakes();
      await expect(mailer.send({ ...message, subject })).rejects.toBeInstanceOf(MailDeliveryError);
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it("turns a send failure into a MailDeliveryError with only a short code, logging the code alone", async () => {
    const failure = Object.assign(new Error("550 ana@ufpe.br rejected SENHA_SMTP_SENTINELA"), {
      code: "EENVELOPE",
      response: "550 5.1.1 ana@ufpe.br",
      command: "RCPT TO",
      rejected: ["ana@ufpe.br"],
    });
    const { mailer, log } = fakes(vi.fn(async () => Promise.reject(failure)));
    const error = await mailer.send(message).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailDeliveryError);
    expect(error).toMatchObject({ code: "EENVELOPE", message: "Falha ao enviar o e-mail." });
    expect((error as Error).cause).toBeUndefined();
    expect(log.warn).toHaveBeenCalledWith({ event: "mail.failed", code: "EENVELOPE" }, "mail.failed");
    const everything = JSON.stringify([log.warn.mock.calls, log.info.mock.calls, (error as Error).message]);
    expect(everything).not.toMatch(/ana@ufpe|SENTINELA|RCPT/);
  });

  it.each([[undefined], ["not a code"], [123]])("uses UNKNOWN for an odd error code %j", async (code) => {
    const { mailer } = fakes(vi.fn(async () => Promise.reject(Object.assign(new Error("x"), { code }))));
    await expect(mailer.send(message)).rejects.toMatchObject({ code: "UNKNOWN" });
  });

  it("refuses a MAIL_FROM that is not one mailbox", () => {
    const log = { info: vi.fn(), warn: vi.fn() };
    expect(() => createSmtpMailer({ ...env, MAIL_FROM: "a@b.com, c@d.com" }, log, vi.fn() as never)).toThrow(/MAIL_FROM/);
  });
});

describe("parseMailbox", () => {
  it("accepts an address with or without a name", () => {
    expect(parseMailbox("a@b.com")).toEqual({ name: "", address: "a@b.com" });
    expect(parseMailbox("Gira <a@b.com>")).toEqual({ name: "Gira", address: "a@b.com" });
  });
  it.each(["", "Gira <a@b.com> <c@d.com>", "a@b.com\r\nBcc: x@y.com", '"Gira" <a@b.com>', "x"])("refuses %j", (value) => {
    expect(parseMailbox(value)).toBeNull();
  });
});

describe("send-test-mail command", () => {
  it.each([
    [["--to", "a@ufpe.br"], "a@ufpe.br"],
    [["--to=a@ufpe.br"], "a@ufpe.br"],
  ])("parses %j", (args, expected) => {
    expect(parseToArgument(args)).toBe(expected);
  });

  it.each([[[]], [["--to"]], [["--to="]], [["--to", "--force"]], [["--to", "a@ufpe.br", "--to", "b@ufpe.br"]], [["--to=a@ufpe.br", "x"]], [["--cc", "a@ufpe.br"]], [["a@ufpe.br"]]])(
    "refuses %j with code 2 without sending",
    async (args) => {
      const mailer = { send: vi.fn() };
      const stderr = { write: vi.fn() };
      expect(parseToArgument(args)).toBeNull();
      expect(await runSendTestMail(args, { mailer, stdout: { write: vi.fn() }, stderr })).toBe(2);
      expect(mailer.send).not.toHaveBeenCalled();
    },
  );

  it("exits 0 on success and 1 on a delivery failure, without echoing the address or the server answer", async () => {
    const out: string[] = [];
    const err: string[] = [];
    const io = { stdout: { write: (text: string) => !!out.push(text) }, stderr: { write: (text: string) => !!err.push(text) } };
    const ok = { send: vi.fn(async () => ({ messageId: "id" })) };
    expect(await runSendTestMail(["--to", "ana@ufpe.br"], { mailer: ok, ...io })).toBe(0);
    expect(ok.send).toHaveBeenCalledWith(expect.objectContaining({ to: "ana@ufpe.br", subject: "Teste de e-mail do Gira" }));
    const failing = { send: vi.fn(async () => Promise.reject(new MailDeliveryError("ECONNECTION"))) };
    expect(await runSendTestMail(["--to", "ana@ufpe.br"], { mailer: failing, ...io })).toBe(1);
    expect(out.join("") + err.join("")).not.toMatch(/ana@ufpe|ECONNECTION/);
  });
});
