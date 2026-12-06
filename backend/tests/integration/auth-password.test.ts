import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionFactory, createUser } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { mockGoogleTokenExchange } from "../support/google.js";
import { createAuth } from "../../src/lib/auth.js";
import { buildTestApp, createFakeMailer, testEnv, type FakeMailer } from "./helpers.js";

const prisma = getTestPrisma();
const frontend = testEnv.FRONTEND_URL;
const headers = { origin: frontend, "content-type": "application/json" };
const PASSWORD = "senha-bem-longa-123";

let ipCounter = 0;
const nextIp = () => `10.2.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

beforeEach(() => resetDatabase(prisma));
afterEach(() => vi.unstubAllGlobals());
afterAll(disconnectTestPrisma);

function setup() {
  const mailer = createFakeMailer();
  return { app: buildTestApp({ mailer }), mailer };
}
type App = ReturnType<typeof setup>["app"];

const newEmail = (domain = "ufpe.br") => `${randomUUID()}@${domain}`;
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

function post(app: App, path: string, payload: unknown, extra: Record<string, string> = {}) {
  return app.inject({ method: "POST", url: `/api/auth${path}`, remoteAddress: nextIp(), headers: { ...headers, ...extra }, payload: payload as object });
}
const signUp = (app: App, email: string, extra: object = {}) =>
  post(app, "/sign-up/email", { name: "Ana Silva", email, password: PASSWORD, callbackURL: "/login?verified=1", ...extra });
const signIn = (app: App, email: string, password = PASSWORD) => post(app, "/sign-in/email", { email, password });

function linkFrom(mailer: FakeMailer, index = 0): string {
  const match = /https?:\/\/\S+/.exec(mailer.messages[index]?.text ?? "");
  if (!match) throw new Error("no link in message");
  return match[0];
}
function openLink(app: App, url: string) {
  const { pathname, search } = new URL(url);
  return app.inject({ method: "GET", url: `${pathname}${search}`, remoteAddress: nextIp() });
}

describe("sign-up", () => {
  it.each(["ufpe.br", "cin.ufpe.br"])("creates an unverified @%s user and sends one verification e-mail", async (domain) => {
    const { app, mailer } = setup();
    const email = newEmail(domain);
    const res = await signUp(app, email);
    await tick();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: true });
    expect(await prisma.user.findUniqueOrThrow({ where: { email } })).toMatchObject({ emailVerified: false, isAdmin: false, image: null });
    expect(mailer.messages).toHaveLength(1);
    expect(mailer.messages[0]).toMatchObject({ to: email, subject: "Confirme seu e-mail no Gira" });
    expect(linkFrom(mailer)).toContain("/api/auth/verify-email?token=");
  });

  it.each(["a@x.ufpe.br.evil.com", "a@ufpe.br.com", "a@evilufpe.br", "a@gmail.com", "a@ufpe.br@evil.com"])("refuses %s with 400 and creates nothing", async (email) => {
    const { app, mailer } = setup();
    const res = await signUp(app, email);
    expect(res.statusCode).toBe(400);
    expect(await prisma.user.count()).toBe(0);
    expect(mailer.messages).toHaveLength(0);
  });

  it.each([
    ["short password", { password: "a".repeat(11) }],
    ["long password", { password: "a".repeat(129) }],
    ["short name", { name: "A" }],
    ["long name", { name: "A".repeat(101) }],
    ["multi-line name", { name: "Ana\nSilva" }],
    ["name with a right-to-left override", { name: "Ana ‮avlis" }],
    ["name with a zero-width space", { name: "Ana​Silva" }],
  ])("refuses %s with 400", async (_label, extra) => {
    const { app } = setup();
    const res = await signUp(app, newEmail(), extra);
    expect(res.statusCode).toBe(400);
    expect(await prisma.user.count()).toBe(0);
  });

  it.each(["https://evil.com/x", "//evil.com", "/\\evil.com", "https://localhost:5173.evil.com/"])("refuses callbackURL %s", async (callbackURL) => {
    const { app } = setup();
    expect([400, 403]).toContain((await signUp(app, newEmail(), { callbackURL })).statusCode);
    expect(await prisma.user.count()).toBe(0);
  });

  it("accepts 12 and 128 character passwords", async () => {
    const { app } = setup();
    expect((await signUp(app, newEmail(), { password: "a".repeat(12) })).statusCode).toBe(200);
    expect((await signUp(app, newEmail(), { password: "a".repeat(128) })).statusCode).toBe(200);
  });

  it("ignores isAdmin, emailVerified and image in the body", async () => {
    const { app } = setup();
    const email = newEmail();
    const res = await signUp(app, email, { isAdmin: true, emailVerified: true, image: "https://evil.com/a.png" });
    expect(res.statusCode).toBe(200);
    expect(await prisma.user.findUniqueOrThrow({ where: { email } })).toMatchObject({ isAdmin: false, emailVerified: false, image: null });
  });

  it("normalizes the e-mail", async () => {
    const { app } = setup();
    const id = randomUUID();
    await signUp(app, `  ${id}@UFPE.br`.trim());
    expect(await prisma.user.findUnique({ where: { email: `${id}@ufpe.br` } })).not.toBeNull();
  });
});

describe("verification and sign-in", () => {
  it("blocks sign-in until verified (403 + resend), then signs in after the link", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await signUp(app, email);
    await tick();

    const blocked = await signIn(app, email);
    await tick();
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
    expect(blocked.headers["set-cookie"]).toBeUndefined();
    expect(mailer.messages).toHaveLength(2);

    const verified = await openLink(app, linkFrom(mailer, 0));
    expect(verified.statusCode).toBe(302);
    expect(verified.headers.location).toBe("/login?verified=1");
    const reused = await openLink(app, linkFrom(mailer, 1));
    expect(reused.statusCode).toBe(302);
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBe(true);

    const ok = await signIn(app, email);
    expect(ok.statusCode).toBe(200);
    expect(String(ok.headers["set-cookie"])).toContain("session_token");
  });

  it("does not verify with a tampered or expired token", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await signUp(app, email);
    await tick();
    const tampered = linkFrom(mailer).replace("token=", "token=x");
    const bad = await openLink(app, tampered);
    expect(new URL(bad.headers.location ?? "", frontend).searchParams.get("error")).toBeTruthy();

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61 * 60 * 1000 });
    try {
      const expired = await openLink(app, linkFrom(mailer));
      expect(new URL(expired.headers.location ?? "", frontend).searchParams.get("error")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBe(false);
  });

  it("answers the same for an unknown e-mail and a wrong password", async () => {
    const { app } = setup();
    const email = newEmail();
    await signUp(app, email);
    const unknown = await signIn(app, newEmail());
    const wrong = await signIn(app, email, "outra-senha-qualquer-1");
    expect(unknown.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.json()).toEqual(wrong.json());
  });

  it("send-verification-email answers 200 for known and unknown e-mails", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await signUp(app, email);
    await tick();
    const known = await post(app, "/send-verification-email", { email });
    const unknown = await post(app, "/send-verification-email", { email: newEmail() });
    await tick();
    expect(known.statusCode).toBe(200);
    expect(unknown.statusCode).toBe(200);
    expect(known.json()).toEqual(unknown.json());
    expect(mailer.messages).toHaveLength(2);
  });
});

describe("no account enumeration", () => {
  it("sign-up with an existing password account answers the same and changes nothing", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    const first = await signUp(app, email);
    await tick();
    await openLink(app, linkFrom(mailer));
    const before = await prisma.user.findUniqueOrThrow({ where: { email }, include: { accounts: true } });

    const again = await signUp(app, email, { name: "Invasor", password: "senha-do-invasor-99" });
    await tick();
    expect(again.statusCode).toBe(first.statusCode);
    expect(again.json()).toEqual(first.json());
    expect(await prisma.user.findUniqueOrThrow({ where: { email }, include: { accounts: true } })).toEqual(before);
    expect(mailer.messages).toHaveLength(2);
    expect(mailer.messages[1]).toMatchObject({ to: email, subject: "Você já tem conta no Gira" });
    expect((await signIn(app, email, "senha-do-invasor-99")).statusCode).toBe(401);
    expect((await signIn(app, email)).statusCode).toBe(200);
  });

  it("sign-up over a Google-only account does not create a password", async () => {
    const { app, mailer } = setup();
    const user = await createUser(prisma, { email: newEmail(), name: "Ana Google" });
    const res = await signUp(app, user.email, { name: "Invasor", password: "senha-do-invasor-99" });
    await tick();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: true });
    expect(await prisma.account.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ name: "Ana Google", emailVerified: true });
    expect(mailer.messages.map((m) => m.subject)).toEqual(["Você já tem conta no Gira"]);
    expect((await signIn(app, user.email, "senha-do-invasor-99")).statusCode).toBe(401);
  });

  it("limits the e-mails one recipient receives", async () => {
    const { app, mailer } = setup();
    const user = await createUser(prisma, { email: newEmail() });
    for (let i = 0; i < 4; i++) await signUp(app, user.email);
    await tick();
    expect(mailer.messages).toHaveLength(3);
  });
});

describe("Google and password on the same e-mail", () => {
  async function googleLogin(app: App, email: string, name = "Ana do Google") {
    const start = await app.inject({
      method: "POST",
      url: "/api/auth/sign-in/social",
      remoteAddress: nextIp(),
      headers,
      payload: { provider: "google", callbackURL: `${frontend}/dashboard`, errorCallbackURL: `${frontend}/login` },
    });
    const url = new URL(start.json().url);
    const cookie = [start.headers["set-cookie"] ?? []].flat().map((c) => c.split(";")[0]).join("; ");
    mockGoogleTokenExchange({ subject: randomUUID(), email, verified: true, hostedDomain: "ufpe.br", name, nonce: url.searchParams.get("nonce") ?? undefined });
    return app.inject({
      method: "GET",
      url: `/api/auth/callback/google?state=${url.searchParams.get("state")}&code=c`,
      remoteAddress: nextIp(),
      headers: { cookie },
    });
  }

  it("links Google to a verified password account (1 user, 2 accounts)", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await signUp(app, email);
    await tick();
    await openLink(app, linkFrom(mailer));

    const callback = await googleLogin(app, email);
    expect(callback.headers.location).toBe(`${frontend}/dashboard`);
    expect(await prisma.user.count()).toBe(1);
    const accounts = await prisma.account.findMany({ where: { user: { email } } });
    expect(accounts.map((a) => a.providerId).sort()).toEqual(["credential", "google"]);
    expect((await signIn(app, email)).statusCode).toBe(200);
  });

  it("drops the unverified password, takes the Google name and revokes sessions", async () => {
    const { app } = setup();
    const email = newEmail();
    await signUp(app, email, { name: "Nome do Atacante" });
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await (await createSessionFactory(prisma)).login({ userId: user.id });
    const oldSession = await prisma.session.findFirstOrThrow({ where: { userId: user.id } });

    const callback = await googleLogin(app, email, "Ana do Google");
    expect(callback.headers.location).toBe(`${frontend}/dashboard`);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ name: "Ana do Google", emailVerified: true });
    expect((await prisma.account.findMany({ where: { userId: user.id } })).map((a) => a.providerId)).toEqual(["google"]);
    expect(await prisma.session.findUnique({ where: { id: oldSession.id } })).toBeNull();
    expect((await signIn(app, email)).statusCode).toBe(401);
  });
});

describe("change-password and disabled paths", () => {
  it("requires a session and the current password, and revokes the other sessions", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await signUp(app, email);
    await tick();
    await openLink(app, linkFrom(mailer));
    const first = await signIn(app, email);
    const second = await signIn(app, email);
    const cookie = (res: typeof first) => [res.headers["set-cookie"] ?? []].flat().map((c) => c.split(";")[0]).join("; ");

    const anonymous = await post(app, "/change-password", { currentPassword: PASSWORD, newPassword: "nova-senha-bem-longa-1" });
    expect(anonymous.statusCode).toBe(401);
    const wrong = await post(app, "/change-password", { currentPassword: "errada-errada-12", newPassword: "nova-senha-bem-longa-1" }, { cookie: cookie(first) });
    expect(wrong.statusCode).toBe(400);

    const changed = await post(app, "/change-password", { currentPassword: PASSWORD, newPassword: "nova-senha-bem-longa-1", revokeOtherSessions: false }, { cookie: cookie(first) });
    expect(changed.statusCode).toBe(200);
    const check = (res: typeof first) => app.inject({ method: "GET", url: "/api/auth/get-session", headers: { cookie: cookie(res) } });
    expect((await check(second)).json()).toBeNull();
    expect((await check(changed)).json()).toMatchObject({ user: { email } });
    expect((await signIn(app, email, "nova-senha-bem-longa-1")).statusCode).toBe(200);
  });

  it.each(["forget-password", "reset-password/abc"])("/api/auth/%s answers 404", async (path) => {
    const { app } = setup();
    expect((await post(app, `/${path}`, { email: newEmail() })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/api/auth/${path}?token=x`, remoteAddress: nextIp() })).statusCode).toBe(404);
  });
});

describe("logs", () => {
  it("record sign-up and mail events without e-mail, password, token or link", async () => {
    const lines: string[] = [];
    const logStream = new Writable({ write: (chunk, _enc, done) => (lines.push(String(chunk)), done()) });
    const mailer = createFakeMailer();
    const app = buildTestApp({ env: { ...testEnv, LOG_LEVEL: "debug" }, mailer, logStream });
    const email = newEmail();
    await signUp(app, email, { name: "Nome Secreto" });
    await signUp(app, email);
    await tick();
    const link = linkFrom(mailer);
    await openLink(app, link);
    await signIn(app, email, "senha-errada-qualquer");
    const log = lines.join("");
    expect(log).toContain("auth.signed_up");
    expect(log).toContain("auth.verification_sent");
    const token = new URL(link).searchParams.get("token") ?? "x";
    for (const secret of [email, PASSWORD, "senha-errada-qualquer", token, "Nome Secreto", "verify-email?token"]) {
      expect(log).not.toContain(secret);
    }
  });
});

describe("sign-in limit per e-mail", () => {
  it("answers 429 after 10 failures for the same e-mail from different IPs, equal for existing and unknown e-mails", async () => {
    const { app } = setup();
    const known = newEmail();
    await signUp(app, known);
    const unknown = newEmail();
    for (const email of [known, unknown]) {
      for (let i = 0; i < 10; i++) expect((await signIn(app, email, "senha-errada-qualquer")).statusCode).toBe(401);
    }
    const blockedKnown = await signIn(app, known, PASSWORD);
    const blockedUnknown = await signIn(app, unknown);
    expect(blockedKnown.statusCode).toBe(429);
    expect(blockedUnknown.statusCode).toBe(429);
    expect(blockedKnown.json()).toEqual(blockedUnknown.json());
    expect((await signIn(app, newEmail())).statusCode).toBe(401);
  });

  it("a successful sign-in resets the count", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await signUp(app, email);
    await tick();
    await openLink(app, linkFrom(mailer));
    for (let i = 0; i < 9; i++) await signIn(app, email, "senha-errada-qualquer");
    expect((await signIn(app, email)).statusCode).toBe(200);
    for (let i = 0; i < 9; i++) expect((await signIn(app, email, "senha-errada-qualquer")).statusCode).toBe(401);
  });
});

describe("change-password limits and log", () => {
  it("allows 5 attempts per 10 minutes, then 429, and logs auth.password_changed with the user id only", async () => {
    const lines: string[] = [];
    const logStream = new Writable({ write: (chunk, _enc, done) => (lines.push(String(chunk)), done()) });
    const mailer = createFakeMailer();
    const app = buildTestApp({ env: { ...testEnv, LOG_LEVEL: "info" }, mailer, logStream });
    const email = newEmail();
    await signUp(app, email);
    await tick();
    await openLink(app, linkFrom(mailer));
    const session = await signIn(app, email);
    let cookie = [session.headers["set-cookie"] ?? []].flat().map((c) => c.split(";")[0]).join("; ");
    const ip = nextIp();
    const change = (currentPassword: string, newPassword: string) =>
      app.inject({ method: "POST", url: "/api/auth/change-password", remoteAddress: ip, headers: { ...headers, cookie }, payload: { currentPassword, newPassword } });

    const first = await change(PASSWORD, "nova-senha-bem-longa-1");
    expect(first.statusCode).toBe(200);
    cookie = [first.headers["set-cookie"] ?? []].flat().map((c) => c.split(";")[0]).join("; ");
    for (let i = 0; i < 4; i++) expect((await change("errada-errada-12", "nova-senha-bem-longa-2")).statusCode).toBe(400);
    expect((await change("nova-senha-bem-longa-1", "nova-senha-bem-longa-3")).statusCode).toBe(429);

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const entries = lines.map((line) => JSON.parse(line) as Record<string, unknown>).filter((entry) => entry.event === "auth.password_changed");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ userId: user.id });
    for (const secret of [email, PASSWORD, "nova-senha-bem-longa-1"]) expect(lines.join("")).not.toContain(secret);
  });
});

describe("better-auth route allowlist", () => {
  // A new better-auth version (or plugin) that opens a route fails here until someone decides about it.
  const ENABLED_PATHS = [
    "/callback/:id",
    "/change-password",
    "/error",
    "/get-session",
    "/ok",
    "/request-password-reset",
    "/reset-password",
    "/send-verification-email",
    "/sign-in/email",
    "/sign-in/social",
    "/sign-out",
    "/sign-up/email",
    "/verify-email",
  ];

  it("exposes exactly the allowlisted paths and no plugin", async () => {
    const auth = createAuth(testEnv, {} as never, createFakeMailer());
    const context = await auth.$context;
    const disabled = new Set(context.options.disabledPaths ?? []);
    const paths = Object.values(auth.api)
      .map((endpoint) => (endpoint as { path?: string }).path)
      .filter((path): path is string => typeof path === "string" && !disabled.has(path))
      // The parameterized reset link is refused in hooks.before (covered by the 404 test above).
      .filter((path) => path !== "/reset-password/:token");
    expect(paths.sort()).toEqual([...ENABLED_PATHS].sort());
    expect((context.options as { plugins?: unknown[] }).plugins ?? []).toEqual([]);
  });

  it("answers 404 for the paths that exist in better-auth but are not allowlisted", async () => {
    const { app } = setup();
    for (const path of ["verify-password", "update-session", "delete-user/callback", "list-sessions", "revoke-session", "revoke-sessions", "revoke-other-sessions", "list-accounts"]) {
      expect((await post(app, `/${path}`, {})).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: `/api/auth/${path}`, remoteAddress: nextIp() })).statusCode).toBe(404);
    }
  });
});

describe("verification link callback and reuse", () => {
  const callbackOf = (url: string) => new URL(url).searchParams.get("callbackURL");

  it("carries the relative callbackURL from sign-up, sign-in resend and send-verification-email", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await signUp(app, email, { callbackURL: "/login?from=signup" });
    await post(app, "/sign-in/email", { email, password: PASSWORD, callbackURL: "/login?from=signin" });
    await post(app, "/send-verification-email", { email, callbackURL: "/login?from=resend" });
    await tick();
    expect(mailer.messages.map((m) => callbackOf(/https?:\/\/\S+/.exec(m.text)?.[0] ?? ""))).toEqual([
      "/login?from=signup",
      "/login?from=signin",
      "/login?from=resend",
    ]);
  });

  it("falls back to /login?verified=1 when no callbackURL is sent", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await post(app, "/sign-up/email", { name: "Ana Silva", email, password: PASSWORD });
    await post(app, "/sign-in/email", { email, password: PASSWORD });
    await post(app, "/send-verification-email", { email });
    await tick();
    expect(mailer.messages).toHaveLength(3);
    for (const message of mailer.messages) expect(callbackOf(/https?:\/\/\S+/.exec(message.text)?.[0] ?? "")).toBe("/login?verified=1");
    const verified = await openLink(app, linkFrom(mailer));
    expect(verified.headers.location).toBe("/login?verified=1");
  });

  it("a reused link redirects with an error and verifies nothing new", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await signUp(app, email, { callbackURL: "/login?verified=1" });
    await tick();
    const link = linkFrom(mailer);
    expect((await openLink(app, link)).headers.location).toBe("/login?verified=1");
    const reused = await openLink(app, link);
    expect(reused.statusCode).toBe(302);
    expect(reused.headers.location).toBe("/login?verified=1&error=INVALID_TOKEN");
  });

  it("an expired link redirects with an error; a forged token for a verified e-mail looks the same as any bad token", async () => {
    const { app, mailer } = setup();
    const email = newEmail();
    await signUp(app, email);
    await tick();
    const link = linkFrom(mailer);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61 * 60 * 1000 });
    try {
      expect((await openLink(app, link)).headers.location).toContain("error=TOKEN_EXPIRED");
    } finally {
      vi.useRealTimers();
    }
    const forgedFor = async (address: string) => {
      const payload = Buffer.from(JSON.stringify({ email: address })).toString("base64url");
      const res = await app.inject({ method: "GET", url: `/api/auth/verify-email?token=aaa.${payload}.bbb&callbackURL=%2Flogin`, remoteAddress: nextIp() });
      return res.headers.location;
    };
    const verifiedUser = await createUser(prisma, { email: newEmail() });
    expect(await forgedFor(verifiedUser.email)).toBe(await forgedFor(newEmail()));

    // Without callbackURL better-auth answers a bad token with 401: a forged token naming a verified
    // account must get exactly that too (a redirect here would reveal that the account exists).
    const forgedNoCallback = async (address: string) => {
      const payload = Buffer.from(JSON.stringify({ email: address })).toString("base64url");
      const res = await app.inject({ method: "GET", url: `/api/auth/verify-email?token=aaa.${payload}.bbb`, remoteAddress: nextIp() });
      return { status: res.statusCode, location: res.headers.location, body: res.body };
    };
    expect(await forgedNoCallback(verifiedUser.email)).toEqual(await forgedNoCallback(newEmail()));
  });
});
