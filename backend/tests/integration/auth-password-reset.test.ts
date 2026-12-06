import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionFactory, createUser } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { mockGoogleTokenExchange } from "../support/google.js";
import { buildTestApp, createFakeMailer, testEnv, type FakeMailer } from "./helpers.js";

const prisma = getTestPrisma();
const frontend = testEnv.FRONTEND_URL;
const headers = { origin: frontend, "content-type": "application/json" };
const PASSWORD = "senha-bem-longa-123";
const NEW_PASSWORD = "outra-senha-bem-longa-9";

let ipCounter = 0;
const nextIp = () => `10.3.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

beforeEach(() => resetDatabase(prisma));
afterEach(() => vi.useRealTimers());
afterAll(disconnectTestPrisma);

function setup(options: { logStream?: Writable; mailer?: FakeMailer } = {}) {
  const mailer = options.mailer ?? createFakeMailer();
  return { app: buildTestApp({ mailer, ...(options.logStream ? { env: { ...testEnv, LOG_LEVEL: "debug" }, logStream: options.logStream } : {}) }), mailer };
}
type App = ReturnType<typeof setup>["app"];

const tick = () => new Promise((resolve) => setTimeout(resolve, 30));
const newEmail = () => `${randomUUID()}@ufpe.br`;
const post = (app: App, path: string, payload: unknown, extra: Record<string, string> = {}) =>
  app.inject({ method: "POST", url: `/api/auth${path}`, remoteAddress: nextIp(), headers: { ...headers, ...extra }, payload: payload as object });
const requestReset = (app: App, email: string, extra: Record<string, string> = {}) => post(app, "/request-password-reset", { email }, extra);
const reset = (app: App, token: string, newPassword = NEW_PASSWORD) => post(app, "/reset-password", { token, newPassword });
const signIn = (app: App, email: string, password: string) => post(app, "/sign-in/email", { email, password });

function tokenFrom(mailer: FakeMailer, index: number): string {
  const link = /https?:\/\/\S+/.exec(mailer.messages[index]?.text ?? "")?.[0] ?? "";
  return new URL(link).hash.replace("#token=", "");
}
const cookieOf = (res: { headers: Record<string, unknown> }) => [res.headers["set-cookie"] ?? []].flat().map((c) => String(c).split(";")[0]).join("; ");

// A verified password account created through the API.
async function passwordAccount(app: App, email = newEmail()) {
  const user = await prisma.user.create({ data: { id: randomUUID(), name: "Ana Silva", email, emailVerified: true } });
  const { hashPassword } = await import("better-auth/crypto");
  await prisma.account.create({
    data: { id: randomUUID(), userId: user.id, providerId: "credential", accountId: user.id, password: await hashPassword(PASSWORD) },
  });
  expect((await signIn(app, email, PASSWORD)).statusCode).toBe(200);
  return user;
}

describe("request-password-reset", () => {
  it("sends one e-mail with a fragment link to FRONTEND_URL, and the same answer for unknown, foreign-domain and unverified e-mails", async () => {
    const { app, mailer } = setup();
    const known = await passwordAccount(app);
    const unverified = await prisma.user.create({ data: { id: randomUUID(), name: "Nova", email: newEmail(), emailVerified: false } });
    const answers: Awaited<ReturnType<typeof requestReset>>[] = [];
    for (const email of [known.email, newEmail(), "alguem@gmail.com", unverified.email]) answers.push(await requestReset(app, email));
    await tick();

    const bodies = answers.map((res) => res.json());
    expect(new Set(answers.map((res) => res.statusCode))).toEqual(new Set([200]));
    for (const body of bodies) expect(body).toEqual({ status: true });
    const normalize = (res: (typeof answers)[number]) => ({ ...res.headers, "x-request-id": "", date: "" });
    for (const res of answers.slice(1)) expect(normalize(res)).toEqual(normalize(answers[0]!));
    expect(mailer.messages.map((m) => m.to).sort()).toEqual([known.email, unverified.email].sort());
    const first = mailer.messages.find((m) => m.to === known.email);
    expect(first?.subject).toBe("Redefina sua senha no Gira");
    expect(first?.text).toMatch(new RegExp(`${frontend}/reset-password#token=\\S+`));
    expect(first?.text).toContain("30 minutos");
  });

  it("builds the link from FRONTEND_URL even with a hostile Host header, and refuses redirectTo", async () => {
    const { app, mailer } = setup();
    const user = await passwordAccount(app);
    await requestReset(app, user.email, { host: "evil.test", "x-forwarded-host": "evil.test" });
    await tick();
    expect(mailer.messages[0]?.text).toContain(`${frontend}/reset-password#token=`);
    expect(mailer.messages[0]?.text).not.toContain("evil.test");

    // A relative redirectTo reaches our hook (400); an external one is already stopped by the origin check (403).
    expect((await post(app, "/request-password-reset", { email: user.email, redirectTo: "/x" })).statusCode).toBe(400);
    expect((await post(app, "/request-password-reset", { email: user.email, redirectTo: "https://evil.test/x" })).statusCode).toBe(403);
    expect(mailer.messages).toHaveLength(1);
  });

  it("stores only a hash of the token", async () => {
    const { app, mailer } = setup();
    const user = await passwordAccount(app);
    await requestReset(app, user.email);
    await tick();
    const token = tokenFrom(mailer, 0);
    const rows = await prisma.verification.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.identifier.startsWith("reset-password:")).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(rows[0]?.value).toBe(user.id);
  });

  it("a new request invalidates the previous token", async () => {
    const { app, mailer } = setup();
    const user = await passwordAccount(app);
    await requestReset(app, user.email);
    await tick();
    await requestReset(app, user.email);
    await tick();
    expect(await prisma.verification.count()).toBe(1);
    expect((await reset(app, tokenFrom(mailer, 0))).statusCode).toBe(400);
    expect((await reset(app, tokenFrom(mailer, 1))).statusCode).toBe(200);
  });

  it("limits e-mails per recipient without changing the answer", async () => {
    const { app, mailer } = setup();
    const user = await passwordAccount(app);
    for (let i = 0; i < 4; i++) expect((await requestReset(app, user.email)).statusCode).toBe(200);
    await tick();
    expect(mailer.messages).toHaveLength(3);
  });
});

describe("reset-password", () => {
  async function requested() {
    const ctx = setup();
    const user = await passwordAccount(ctx.app);
    await requestReset(ctx.app, user.email);
    await tick();
    return { ...ctx, user, token: tokenFrom(ctx.mailer, 0) };
  }

  it("sets the new password, drops every session, verifies the e-mail and warns the owner", async () => {
    const { app, mailer, user, token } = await requested();
    const session = await (await createSessionFactory(prisma)).login({ userId: user.id });
    const sessionCookie = session.headers.get("cookie") ?? "";

    const res = await reset(app, token);
    await tick();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: true });
    expect((await signIn(app, user.email, NEW_PASSWORD)).statusCode).toBe(200);
    expect((await signIn(app, user.email, PASSWORD)).statusCode).toBe(401);
    expect(await prisma.session.count({ where: { id: session.session.id } })).toBe(0);
    const me = await app.inject({ method: "GET", url: "/api/me", headers: { cookie: sessionCookie } });
    expect(me.statusCode).toBe(401);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerified).toBe(true);
    const notice = mailer.messages.find((m) => m.subject === "Sua senha do Gira foi alterada");
    expect(notice).toMatchObject({ to: user.email });
    expect(notice?.text).not.toMatch(/https?:|token/i);
    expect(notice?.text).toContain("Esqueci a senha");
  });

  it("answers the same 400 for a used, forged and expired token", async () => {
    const { app, mailer, user, token } = await requested();
    expect((await reset(app, token)).statusCode).toBe(200);
    const used = await reset(app, token);
    const forged = await reset(app, "token-que-nunca-existiu");
    expect(used.statusCode).toBe(400);
    expect(used.json()).toEqual(forged.json());

    await requestReset(app, user.email);
    await tick();
    const fresh = tokenFrom(mailer, mailer.messages.length - 1);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31 * 60 * 1000 });
    const expired = await reset(app, fresh);
    vi.useRealTimers();
    expect(expired.statusCode).toBe(400);
    expect(expired.json()).toEqual(forged.json());
  });

  it.each([11, 129])("a %i character password gives 400 and does not consume the token", async (length) => {
    const { app, token, user } = await requested();
    expect((await reset(app, token, "a".repeat(length))).statusCode).toBe(400);
    expect((await signIn(app, user.email, PASSWORD)).statusCode).toBe(200);
    expect((await reset(app, token)).statusCode).toBe(200);
  });

  it("refuses the token in the query string and the GET link", async () => {
    const { app, token } = await requested();
    const query = await app.inject({
      method: "POST",
      url: `/api/auth/reset-password?token=${token}`,
      remoteAddress: nextIp(),
      headers,
      payload: { newPassword: NEW_PASSWORD },
    });
    expect(query.statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: `/api/auth/reset-password/${token}`, remoteAddress: nextIp() })).statusCode).toBe(404);
    expect((await post(app, "/forget-password", { email: "a@ufpe.br" })).statusCode).toBe(404);
  });

  it("clears the per-e-mail sign-in block", async () => {
    const { app, token, user } = await requested();
    for (let i = 0; i < 10; i++) await signIn(app, user.email, "senha-errada-qualquer");
    expect((await signIn(app, user.email, PASSWORD)).statusCode).toBe(429);
    await reset(app, token);
    expect((await signIn(app, user.email, NEW_PASSWORD)).statusCode).toBe(200);
  });

  it("an unverified account made by a third party loses its name and image and is verified", async () => {
    const { app, mailer } = setup();
    const email = `vitima.${randomUUID().slice(0, 8)}@ufpe.br`;
    await post(app, "/sign-up/email", { name: "Nome do Atacante", email, password: "senha-do-atacante-1", callbackURL: "/login" });
    await prisma.user.update({ where: { email }, data: { image: "https://evil.test/a.png" } });
    await tick();
    await requestReset(app, email);
    await tick();
    const resetMail = mailer.messages.find((m) => m.subject === "Redefina sua senha no Gira");
    const token = new URL(/https?:\/\/\S+/.exec(resetMail?.text ?? "")?.[0] ?? "").hash.replace("#token=", "");
    expect((await reset(app, token)).statusCode).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user).toMatchObject({ emailVerified: true, name: email.split("@")[0], image: null });
    expect((await signIn(app, email, "senha-do-atacante-1")).statusCode).toBe(401);
    expect((await signIn(app, email, NEW_PASSWORD)).statusCode).toBe(200);
  });

  it("a Google-only account gets a password and still signs in with Google (1 user)", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    const user = await createUser(prisma, { email });
    await prisma.account.create({ data: { id: randomUUID(), userId: user.id, providerId: "google", accountId: randomUUID() } });
    await requestReset(app, email);
    await tick();
    expect((await reset(app, tokenFrom(mailer, 0))).statusCode).toBe(200);
    expect((await signIn(app, email, NEW_PASSWORD)).statusCode).toBe(200);

    const start = await post(app, "/sign-in/social", { provider: "google", callbackURL: `${frontend}/dashboard`, errorCallbackURL: `${frontend}/login` });
    const url = new URL(start.json().url);
    mockGoogleTokenExchange({ subject: randomUUID(), email, verified: true, hostedDomain: "ufpe.br", nonce: url.searchParams.get("nonce") ?? undefined });
    const callback = await app.inject({
      method: "GET",
      url: `/api/auth/callback/google?state=${url.searchParams.get("state")}&code=c`,
      remoteAddress: nextIp(),
      headers: { cookie: cookieOf(start) },
    });
    expect(callback.headers.location).toBe(`${frontend}/dashboard`);
    expect(await prisma.user.count()).toBe(1);
    const providers = (await prisma.account.findMany({ where: { userId: user.id } })).map((a) => a.providerId).sort();
    expect(providers).toEqual(["credential", "google", "google"]);
  });
});

describe("change-password notice", () => {
  it("also sends the password-changed e-mail", async () => {
    const { app, mailer } = setup();
    const user = await passwordAccount(app);
    const session = await signIn(app, user.email, PASSWORD);
    const res = await post(app, "/change-password", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }, { cookie: cookieOf(session) });
    await tick();
    expect(res.statusCode).toBe(200);
    expect(mailer.messages.map((m) => m.subject)).toEqual(["Sua senha do Gira foi alterada"]);
  });
});

describe("logs", () => {
  it("never carry the e-mail, token or password, even when the mailer fails", async () => {
    const lines: string[] = [];
    const logStream = new Writable({ write: (chunk, _enc, done) => (lines.push(String(chunk)), done()) });
    const mailer = createFakeMailer();
    const { app } = setup({ logStream, mailer });
    const user = await passwordAccount(app);
    await requestReset(app, user.email);
    await requestReset(app, newEmail());
    await tick();
    const token = tokenFrom(mailer, 0);
    await reset(app, token);

    const failing: FakeMailer = { messages: [], send: async () => Promise.reject(new Error(`falha para ${user.email} ${token}`)) };
    const failingCtx = setup({ logStream, mailer: failing });
    await requestReset(failingCtx.app, user.email);
    await tick();

    const log = lines.join("");
    expect(log.match(/auth\.password_reset_requested/g)).toHaveLength(3);
    expect(log).toContain("auth.password_reset");
    for (const secret of [user.email, token, NEW_PASSWORD, PASSWORD]) expect(log).not.toContain(secret);
  });
});

describe("forwarded host from a trusted proxy", () => {
  it("does not change the link in the e-mail", async () => {
    const mailer = createFakeMailer();
    const app = buildTestApp({ env: { ...testEnv, TRUST_PROXY: "10.0.0.0/8" }, mailer });
    const user = await passwordAccount(app);
    await app.inject({
      method: "POST",
      url: "/api/auth/request-password-reset",
      remoteAddress: "10.4.4.4",
      headers: { ...headers, "x-forwarded-host": "evil.test", "x-forwarded-proto": "http", "x-forwarded-for": "203.0.113.9" },
      payload: { email: user.email },
    });
    await tick();
    expect(mailer.messages).toHaveLength(1);
    expect(mailer.messages[0]?.text).toContain(`${frontend}/reset-password#token=`);
    expect(mailer.messages[0]?.text).not.toContain("evil.test");
  });
});
