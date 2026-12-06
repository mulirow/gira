import { afterAll, describe, expect, it } from "vitest";
import { disconnectTestPrisma } from "../support/database.js";
import { buildTestApp, testEnv } from "./helpers.js";

afterAll(disconnectTestPrisma);

function signIn(app: ReturnType<typeof buildTestApp>, ip: string, headers: Record<string, string> = {}) {
  return app.inject({
    method: "POST",
    url: "/api/auth/sign-in/social",
    remoteAddress: ip,
    headers: { origin: testEnv.FRONTEND_URL, "content-type": "application/json", ...headers },
    payload: { provider: "google", callbackURL: `${testEnv.FRONTEND_URL}/dashboard` },
  });
}

describe("rate limit on /api/auth/sign-in/social", () => {
  it("answers 429 after 10 requests from the same IP, even when x-forwarded-for changes", async () => {
    const app = buildTestApp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await signIn(app, "10.9.9.9", { "x-forwarded-for": `203.0.113.${i}`, "x-real-ip": `198.51.100.${i}` })).statusCode);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(200));
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it("does not let one IP exhaust the limit of another", async () => {
    const app = buildTestApp();
    for (let i = 0; i < 11; i++) await signIn(app, "10.9.8.1");
    expect((await signIn(app, "10.9.8.2")).statusCode).toBe(200);
  });

  it("ignores a forged x-gira-client-ip header", async () => {
    const app = buildTestApp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await signIn(app, "10.9.7.1", { "x-gira-client-ip": `192.0.2.${i}` })).statusCode);
    expect(statuses[10]).toBe(429);
  });
});

describe("rate limit on the e-mail and password routes", () => {
  const post = (app: ReturnType<typeof buildTestApp>, path: string, payload: object, ip: string) =>
    app.inject({
      method: "POST",
      url: `/api/auth${path}`,
      remoteAddress: ip,
      headers: { origin: testEnv.FRONTEND_URL, "content-type": "application/json" },
      payload,
    });
  const verify = (app: ReturnType<typeof buildTestApp>, ip: string) =>
    app.inject({ method: "GET", url: "/api/auth/verify-email?token=invalid&callbackURL=%2F", remoteAddress: ip });

  async function statuses(count: number, call: (i: number) => Promise<{ statusCode: number }>) {
    const result: number[] = [];
    for (let i = 0; i < count; i++) result.push((await call(i)).statusCode);
    return result;
  }

  it("sign-in/email: 10 per minute", async () => {
    const app = buildTestApp();
    const result = await statuses(11, () => post(app, "/sign-in/email", { email: "a@ufpe.br", password: "senha-qualquer-123" }, "10.8.1.1"));
    expect(result.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(result[10]).toBe(429);
  });

  it("sign-up/email: 5 per 10 minutes", async () => {
    const app = buildTestApp();
    const result = await statuses(6, (i) =>
      post(app, "/sign-up/email", { name: "Ana Silva", email: `rl${i}@ufpe.br`, password: "senha-bem-longa-123" }, "10.8.2.1"),
    );
    expect(result.slice(0, 5)).toEqual(Array(5).fill(200));
    expect(result[5]).toBe(429);
  });

  it("send-verification-email: 3 per 10 minutes", async () => {
    const app = buildTestApp();
    const result = await statuses(4, () => post(app, "/send-verification-email", { email: "a@ufpe.br" }, "10.8.3.1"));
    expect(result.slice(0, 3)).toEqual(Array(3).fill(200));
    expect(result[3]).toBe(429);
  });

  it("verify-email: 10 per minute", async () => {
    const app = buildTestApp();
    const result = await statuses(11, () => verify(app, "10.8.4.1"));
    expect(result.slice(0, 10)).not.toContain(429);
    expect(result[10]).toBe(429);
  });
});

describe("rate limit on the password reset routes", () => {
  const post = (app: ReturnType<typeof buildTestApp>, path: string, payload: object, ip: string) =>
    app.inject({
      method: "POST",
      url: `/api/auth${path}`,
      remoteAddress: ip,
      headers: { origin: testEnv.FRONTEND_URL, "content-type": "application/json" },
      payload,
    });

  it("request-password-reset: 3 per 10 minutes", async () => {
    const app = buildTestApp();
    const result: number[] = [];
    for (let i = 0; i < 4; i++) result.push((await post(app, "/request-password-reset", { email: "a@ufpe.br" }, "10.8.5.1")).statusCode);
    expect(result).toEqual([200, 200, 200, 429]);
  });

  it("reset-password: 5 per 10 minutes", async () => {
    const app = buildTestApp();
    const result: number[] = [];
    for (let i = 0; i < 6; i++) result.push((await post(app, "/reset-password", { token: "x", newPassword: "senha-bem-longa-123" }, "10.8.6.1")).statusCode);
    expect(result).toEqual([400, 400, 400, 400, 400, 429]);
  });
});

describe("client IP behind a trusted proxy", () => {
  const trusted = { ...testEnv, TRUST_PROXY: "10.0.0.0/8" };
  const call = (app: ReturnType<typeof buildTestApp>, remoteAddress: string, forwardedFor?: string) =>
    app.inject({
      method: "POST",
      url: "/api/auth/sign-in/social",
      remoteAddress,
      headers: {
        origin: testEnv.FRONTEND_URL,
        "content-type": "application/json",
        ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
      },
      payload: { provider: "google", callbackURL: `${testEnv.FRONTEND_URL}/dashboard` },
    });

  it("separates clients by the X-Forwarded-For of a trusted proxy", async () => {
    const app = buildTestApp({ env: trusted });
    for (let i = 0; i < 11; i++) await call(app, "10.5.0.1", "203.0.113.1");
    expect((await call(app, "10.5.0.1", "203.0.113.1")).statusCode).toBe(429);
    expect((await call(app, "10.5.0.1", "203.0.113.2")).statusCode).toBe(200);
  });

  it("ignores X-Forwarded-For from a source that is not a trusted proxy", async () => {
    const app = buildTestApp({ env: trusted });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await call(app, "198.51.100.7", `203.0.113.${i}`)).statusCode);
    expect(statuses[10]).toBe(429);
  });

  it("trusts nobody when TRUST_PROXY is empty", async () => {
    const app = buildTestApp({ env: { ...testEnv, TRUST_PROXY: "" } });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await call(app, "10.5.0.9", `203.0.113.${i}`)).statusCode);
    expect(statuses[10]).toBe(429);
  });
});
