import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionFactory, createUser } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { mockGoogleTokenExchange, type GoogleProfile } from "../support/google.js";
import { buildTestApp, testEnv } from "./helpers.js";

const prisma = getTestPrisma();
const frontend = testEnv.FRONTEND_URL;
const jsonFromFrontend = { origin: frontend, "content-type": "application/json" };

// The rate limit is per IP: every flow in this file uses its own address.
let ipCounter = 0;
const nextIp = () => `10.1.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

beforeEach(() => resetDatabase(prisma));
afterEach(() => vi.unstubAllGlobals());
afterAll(disconnectTestPrisma);

type App = ReturnType<typeof buildTestApp>;

function cookieHeader(setCookie: string | string[] | undefined) {
  return [setCookie ?? []].flat().map((cookie) => cookie.split(";")[0]).join("; ");
}

async function startGoogleSignIn(app: App, options: { ip?: string; headers?: Record<string, string> } = {}) {
  const ip = options.ip ?? nextIp();
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/sign-in/social",
    remoteAddress: ip,
    headers: { ...jsonFromFrontend, ...options.headers },
    payload: { provider: "google", callbackURL: `${frontend}/dashboard`, errorCallbackURL: `${frontend}/login` },
  });
  expect(res.statusCode).toBe(200);
  const authorizationUrl = new URL(res.json().url);
  const state = authorizationUrl.searchParams.get("state") ?? "";
  return {
    ip,
    res,
    authorizationUrl,
    state,
    nonce: authorizationUrl.searchParams.get("nonce") ?? undefined,
    cookie: cookieHeader(res.headers["set-cookie"]),
  };
}

async function googleLogin(app: App, profile: Omit<GoogleProfile, "nonce">) {
  const start = await startGoogleSignIn(app);
  const { idToken } = mockGoogleTokenExchange({ ...profile, nonce: start.nonce });
  const callback = await app.inject({
    method: "GET",
    url: `/api/auth/callback/google?state=${start.state}&code=google-test-code`,
    remoteAddress: start.ip,
    headers: { cookie: start.cookie },
  });
  return { start, callback, idToken };
}

describe("Google sign-in start", () => {
  it("returns the Google URL with prompt=select_account, without hd, and a fixed redirect_uri", async () => {
    const { authorizationUrl, res } = await startGoogleSignIn(buildTestApp());
    expect(res.json().redirect).toBe(true);
    expect(authorizationUrl.origin).toBe("https://accounts.google.com");
    expect(authorizationUrl.searchParams.get("prompt")).toBe("select_account");
    expect(authorizationUrl.searchParams.has("hd")).toBe(false);
    expect(authorizationUrl.searchParams.get("redirect_uri")).toBe(`${testEnv.BETTER_AUTH_URL}/api/auth/callback/google`);
  });

  it("does not take the redirect_uri from the Host header", async () => {
    const { authorizationUrl } = await startGoogleSignIn(buildTestApp(), { headers: { host: "evil.com" } });
    expect(authorizationUrl.searchParams.get("redirect_uri")).toBe(`${testEnv.BETTER_AUTH_URL}/api/auth/callback/google`);
  });

  it("refuses an untrusted origin with 403", async () => {
    const res = await buildTestApp().inject({
      method: "POST",
      url: "/api/auth/sign-in/social",
      remoteAddress: nextIp(),
      headers: { ...jsonFromFrontend, origin: "https://x.ufpe.br" },
      payload: { provider: "google", callbackURL: `${frontend}/dashboard` },
    });
    expect(res.statusCode).toBe(403);
  });

  it("refuses sign-in with a client-supplied idToken", async () => {
    const res = await buildTestApp().inject({
      method: "POST",
      url: "/api/auth/sign-in/social",
      remoteAddress: nextIp(),
      headers: jsonFromFrontend,
      payload: { provider: "google", idToken: { token: "header.payload.signature" } },
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(await prisma.user.count()).toBe(0);
  });
});

describe("Google callback", () => {
  it.each(["ufpe.br", "cin.ufpe.br"])("accepts a verified @%s account (any e-mail case)", async (domain) => {
    const app = buildTestApp();
    const subject = randomUUID();
    const email = `${subject}@${domain.toUpperCase()}`;

    const { callback } = await googleLogin(app, { subject, email, verified: true, hostedDomain: domain });

    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe(`${frontend}/dashboard`);
    const account = await prisma.account.findFirstOrThrow({
      where: { providerId: "google", accountId: subject },
      include: { user: true },
    });
    expect(account.user).toMatchObject({ email: email.toLowerCase(), emailVerified: true, isAdmin: false });
    const session = await app.inject({
      method: "GET",
      url: "/api/auth/get-session",
      headers: { cookie: cookieHeader(callback.headers["set-cookie"]) },
    });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toMatchObject({ user: { id: account.userId } });
  });

  it("stores the Google access and refresh tokens encrypted and does not keep the id_token", async () => {
    const subject = randomUUID();
    const { callback, idToken } = await googleLogin(buildTestApp(), {
      subject,
      email: `${subject}@ufpe.br`,
      verified: true,
      hostedDomain: "ufpe.br",
    });
    expect(callback.statusCode).toBe(302);

    const account = await prisma.account.findFirstOrThrow({ where: { providerId: "google", accountId: subject } });
    for (const [stored, original] of [
      [account.accessToken, "google-test-access-token"],
      [account.refreshToken, "google-test-refresh-token"],
    ] as const) {
      expect(stored).toBeTruthy();
      expect(stored).not.toBe(original);
      expect(stored).not.toContain(original);
    }
    // better-auth does not encrypt the id_token, so it is not persisted at all.
    expect(account.idToken).toBeNull();
    expect(JSON.stringify(account)).not.toContain(idToken.split(".")[1] ?? "x");
  });

  it("does not keep the id_token on later logins either (existing account is updated)", async () => {
    const app = buildTestApp();
    const subject = randomUUID();
    const profile = { subject, email: `${subject}@ufpe.br`, verified: true, hostedDomain: "ufpe.br" };
    await googleLogin(app, profile);
    const second = await googleLogin(app, profile);
    expect(second.callback.statusCode).toBe(302);

    const account = await prisma.account.findFirstOrThrow({ where: { providerId: "google", accountId: subject } });
    expect(account.idToken).toBeNull();
    expect(account.accessToken).not.toBe("google-test-access-token");
  });

  it("sets a HttpOnly, SameSite=Lax session cookie on Path=/ without Domain", async () => {
    const subject = randomUUID();
    const { callback } = await googleLogin(buildTestApp(), {
      subject,
      email: `${subject}@ufpe.br`,
      verified: true,
      hostedDomain: "ufpe.br",
    });
    const sessionCookie = [callback.headers["set-cookie"] ?? []].flat().find((c) => c.includes("session_token"));
    expect(sessionCookie).toMatch(/HttpOnly/i);
    expect(sessionCookie).toMatch(/SameSite=Lax/i);
    expect(sessionCookie).toMatch(/Path=\//i);
    expect(sessionCookie).not.toMatch(/Domain=/i);
  });

  it.each([
    { name: "unverified e-mail", domain: "ufpe.br", verified: false, hostedDomain: "ufpe.br" },
    { name: "other e-mail domain", domain: "example.invalid", verified: true, hostedDomain: "ufpe.br" },
    { name: "x@ufpe.br.evil.com", domain: "ufpe.br.evil.com", verified: true, hostedDomain: "ufpe.br" },
    { name: "x@evilufpe.br", domain: "evilufpe.br", verified: true, hostedDomain: "ufpe.br" },
    { name: "x@outro.ufpe.br", domain: "outro.ufpe.br", verified: true, hostedDomain: "ufpe.br" },
    { name: "other Workspace (hd)", domain: "ufpe.br", verified: true, hostedDomain: "example.invalid" },
    { name: "missing hd", domain: "ufpe.br", verified: true, hostedDomain: undefined },
  ])("refuses $name without creating user, account or session", async ({ domain, verified, hostedDomain }) => {
    const subject = randomUUID();
    const email = `${subject}@${domain}`;

    const { callback } = await googleLogin(buildTestApp(), { subject, email, verified, hostedDomain });

    expect(callback.statusCode).toBe(302);
    const location = new URL(callback.headers.location ?? "", frontend);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("error")).toBeTruthy();
    expect(cookieHeader(callback.headers["set-cookie"])).not.toContain("session_token");
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    expect(await prisma.account.count({ where: { accountId: subject } })).toBe(0);
    expect(await prisma.session.count()).toBe(0);
  });

  it("refuses an existing user whose Google profile now comes from another Workspace", async () => {
    const subject = randomUUID();
    const user = await createUser(prisma, { email: `${subject}@ufpe.br` });
    await prisma.account.create({ data: { id: randomUUID(), accountId: subject, providerId: "google", userId: user.id } });

    const { callback } = await googleLogin(buildTestApp(), {
      subject,
      email: user.email,
      verified: true,
      hostedDomain: "example.invalid",
    });

    expect(new URL(callback.headers.location ?? "", frontend).searchParams.get("error")).toBeTruthy();
    expect(cookieHeader(callback.headers["set-cookie"])).not.toContain("session_token");
    expect(await prisma.session.count()).toBe(0);
  });

  it("refuses a callback with a missing or tampered state", async () => {
    const app = buildTestApp();
    const start = await startGoogleSignIn(app);
    const subject = randomUUID();
    mockGoogleTokenExchange({ subject, email: `${subject}@ufpe.br`, verified: true, hostedDomain: "ufpe.br", nonce: start.nonce });

    for (const query of ["code=google-test-code", `state=${start.state}x&code=google-test-code`]) {
      const res = await app.inject({
        method: "GET",
        url: `/api/auth/callback/google?${query}`,
        remoteAddress: start.ip,
        headers: { cookie: start.cookie },
      });
      expect(cookieHeader(res.headers["set-cookie"])).not.toContain("session_token");
    }
    expect(await prisma.user.count()).toBe(0);
  });

  it("does not log e-mail, code, state, cookies or the id_token during a full login", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildTestApp({ env: { ...testEnv, LOG_LEVEL: "info" }, logStream });
    const subject = randomUUID();
    const email = `${subject}@ufpe.br`;
    const start = await startGoogleSignIn(app);
    const { idToken } = mockGoogleTokenExchange({ subject, email, verified: true, hostedDomain: "ufpe.br", nonce: start.nonce });
    const callback = await app.inject({
      method: "GET",
      url: `/api/auth/callback/google?state=${start.state}&code=google-test-code`,
      remoteAddress: start.ip,
      headers: { cookie: start.cookie },
    });
    expect(callback.statusCode).toBe(302);

    const logs = lines.join("");
    const sessionCookieValue = cookieHeader(callback.headers["set-cookie"]).split("=")[1] ?? "";
    expect(logs).toContain("requestId");
    for (const secret of [email, subject, "google-test-code", start.state, idToken, sessionCookieValue, "google-test-access-token"]) {
      expect(logs).not.toContain(secret);
    }
  });
});

describe("sessions", () => {
  it("returns the session when valid, null when anonymous and null once expired", async () => {
    const app = buildTestApp();
    const user = await createUser(prisma);
    const session = await (await createSessionFactory(prisma)).login({ userId: user.id });
    const headers = { cookie: session.headers.get("cookie") ?? "" };

    const anonymous = await app.inject({ method: "GET", url: "/api/auth/get-session" });
    expect(anonymous.statusCode).toBe(200);
    expect(anonymous.json()).toBeNull();
    const valid = await app.inject({ method: "GET", url: "/api/auth/get-session", headers });
    expect(valid.json()).toMatchObject({ user: { id: user.id } });

    await prisma.session.update({ where: { token: session.token }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    const expired = await app.inject({ method: "GET", url: "/api/auth/get-session", headers });
    expect(expired.statusCode).toBe(200);
    expect(expired.json()).toBeNull();
  });

  it("sign-out clears the cookie and deletes the session", async () => {
    const user = await createUser(prisma);
    const session = await (await createSessionFactory(prisma)).login({ userId: user.id });

    const res = await buildTestApp().inject({
      method: "POST",
      url: "/api/auth/sign-out",
      remoteAddress: nextIp(),
      headers: { ...jsonFromFrontend, cookie: session.headers.get("cookie") ?? "" },
      payload: {},
    });

    expect(res.statusCode).toBe(200);
    expect([res.headers["set-cookie"] ?? []].flat().join("\n")).toMatch(/session_token=;.*Max-Age=0/i);
    expect(await prisma.session.findUnique({ where: { token: session.token } })).toBeNull();
  });

  it("refuses sign-out from an untrusted origin and keeps the session", async () => {
    const user = await createUser(prisma);
    const session = await (await createSessionFactory(prisma)).login({ userId: user.id });

    const res = await buildTestApp().inject({
      method: "POST",
      url: "/api/auth/sign-out",
      remoteAddress: nextIp(),
      headers: { ...jsonFromFrontend, origin: "https://x.ufpe.br", cookie: session.headers.get("cookie") ?? "" },
      payload: {},
    });

    expect(res.statusCode).toBe(403);
    expect(await prisma.session.findUnique({ where: { token: session.token } })).not.toBeNull();
  });
});

describe("disabled better-auth paths", () => {
  it.each(["link-social", "unlink-account", "update-user", "change-email", "delete-user", "get-access-token", "refresh-token", "account-info"])(
    "/api/auth/%s answers 404",
    async (path) => {
      const app = buildTestApp();
      const user = await createUser(prisma);
      const session = await (await createSessionFactory(prisma)).login({ userId: user.id });
      const headers = { ...jsonFromFrontend, cookie: session.headers.get("cookie") ?? "" };
      const post = await app.inject({ method: "POST", url: `/api/auth/${path}`, remoteAddress: nextIp(), headers, payload: { isAdmin: true } });
      const get = await app.inject({ method: "GET", url: `/api/auth/${path}`, remoteAddress: nextIp(), headers });
      expect(post.statusCode).toBe(404);
      expect(get.statusCode).toBe(404);
      expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ isAdmin: false });
    },
  );
});

describe("open redirect protection", () => {
  const signIn = (payload: Record<string, string>) =>
    buildTestApp().inject({
      method: "POST",
      url: "/api/auth/sign-in/social",
      remoteAddress: nextIp(),
      headers: jsonFromFrontend,
      payload: { provider: "google", ...payload },
    });

  it.each([
    "https://evil.com/x",
    "//evil.com",
    "/\\evil.com",
    "https://ufpe.br.evil.com",
    "http://localhost:5173.evil.com",
    "javascript:alert(1)",
  ])("refuses callbackURL %j", async (callbackURL) => {
    const res = await signIn({ callbackURL, errorCallbackURL: `${frontend}/login` });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    expect(res.json().url).toBeUndefined();
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it.each(["https://evil.com/x", "//evil.com", "javascript:alert(1)"])("refuses errorCallbackURL %j", async (errorCallbackURL) => {
    const res = await signIn({ callbackURL: `${frontend}/dashboard`, errorCallbackURL });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    expect(res.json().url).toBeUndefined();
  });

  it("accepts a relative callbackURL on the trusted origin", async () => {
    const res = await signIn({ callbackURL: "/dashboard", errorCallbackURL: "/login" });
    expect(res.statusCode).toBe(200);
  });
});

describe("production cookies", () => {
  const production = {
    ...testEnv,
    NODE_ENV: "production" as const,
    BETTER_AUTH_URL: "https://api.gira.ufpe.br",
    FRONTEND_URL: "https://gira.ufpe.br",
  };

  it("issues Secure, __Secure- prefixed, HttpOnly cookies without Domain", async () => {
    const app = buildTestApp({ env: production });
    const origin = production.FRONTEND_URL;
    const ip = nextIp();
    const start = await app.inject({
      method: "POST",
      url: "/api/auth/sign-in/social",
      remoteAddress: ip,
      headers: { origin, "content-type": "application/json" },
      payload: { provider: "google", callbackURL: `${origin}/dashboard`, errorCallbackURL: `${origin}/login` },
    });
    expect(start.statusCode).toBe(200);
    const url = new URL(start.json().url);
    const subject = randomUUID();
    mockGoogleTokenExchange({
      subject,
      email: `${subject}@ufpe.br`,
      verified: true,
      hostedDomain: "ufpe.br",
      nonce: url.searchParams.get("nonce") ?? undefined,
    });
    const callback = await app.inject({
      method: "GET",
      url: `/api/auth/callback/google?state=${url.searchParams.get("state")}&code=google-test-code`,
      remoteAddress: ip,
      headers: { cookie: cookieHeader(start.headers["set-cookie"]) },
    });

    expect(callback.statusCode).toBe(302);
    const cookies = [callback.headers["set-cookie"] ?? []].flat();
    const session = cookies.find((cookie) => cookie.includes("session_token"));
    expect(session).toMatch(/^__Secure-/);
    expect(session).toMatch(/; Secure/i);
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=Lax/i);
    expect(session).not.toMatch(/Domain=/i);
    for (const cookie of [...cookies, ...[start.headers["set-cookie"] ?? []].flat()]) {
      expect(cookie).toMatch(/; Secure/i);
    }
  });
});
