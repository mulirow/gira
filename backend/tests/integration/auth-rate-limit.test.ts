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
