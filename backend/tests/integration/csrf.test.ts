import { afterAll, describe, expect, it } from "vitest";
import { disconnectTestPrisma } from "../support/database.js";
import { buildTestApp, testEnv } from "./helpers.js";

afterAll(disconnectTestPrisma);

function buildApp() {
  const app = buildTestApp();
  app.post("/api/csrf-check", async () => ({ ok: true }));
  app.get("/api/csrf-check", async () => ({ ok: true }));
  return app;
}

const forbidden = { code: "FORBIDDEN", message: "Você não tem permissão para esta ação." };

describe("CSRF protection on unsafe /api requests", () => {
  const post = (headers: Record<string, string>) =>
    buildApp().inject({ method: "POST", url: "/api/csrf-check", headers: { "content-type": "application/json", ...headers }, payload: {} });

  it("refuses a POST without Origin", async () => {
    const res = await post({});
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(forbidden);
  });

  it.each(["https://x.ufpe.br", "https://ufpe.br.evil.com", "null"])("refuses a POST with Origin %s", async (origin) => {
    expect((await post({ origin })).statusCode).toBe(403);
  });

  it("accepts the frontend origin and the backend origin", async () => {
    expect((await post({ origin: testEnv.FRONTEND_URL })).statusCode).toBe(200);
    expect((await post({ origin: new URL(testEnv.BETTER_AUTH_URL).origin })).statusCode).toBe(200);
  });

  it("does not require Origin for safe methods", async () => {
    expect((await buildApp().inject({ method: "GET", url: "/api/csrf-check" })).statusCode).toBe(200);
  });

  it("accepts only application/json bodies: text/plain gets 415", async () => {
    const res = await buildApp().inject({
      method: "POST",
      url: "/api/csrf-check",
      headers: { origin: testEnv.FRONTEND_URL, "content-type": "text/plain" },
      payload: "x",
    });
    expect(res.statusCode).toBe(415);
  });
});

describe("forwarded headers from a trusted proxy", () => {
  const trusted = { ...testEnv, TRUST_PROXY: "10.0.0.0/8" };

  it("X-Forwarded-Host and -Proto do not change the CSRF decision", async () => {
    const app = buildTestApp({ env: trusted });
    app.post("/api/csrf-check", async () => ({ ok: true }));
    const forged = { "content-type": "application/json", "x-forwarded-host": "evil.test", "x-forwarded-proto": "https" };
    const post = (origin: string) =>
      app.inject({ method: "POST", url: "/api/csrf-check", remoteAddress: "10.1.1.1", headers: { ...forged, origin }, payload: {} });
    expect((await post("https://evil.test")).statusCode).toBe(403);
    expect((await post(testEnv.FRONTEND_URL)).statusCode).toBe(200);
  });
});
