import { describe, expect, it } from "vitest";
import { buildTestApp } from "./helpers.js";

describe("GET /health", () => {
  const app = buildTestApp();

  it("returns exactly { status: 'ok' }", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("echoes a valid x-request-id", async () => {
    const res = await app.inject({ method: "GET", url: "/health", headers: { "x-request-id": "req-123.abc" } });
    expect(res.headers["x-request-id"]).toBe("req-123.abc");
  });

  it("generates a UUID when x-request-id is missing or invalid", async () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const missing = await app.inject({ method: "GET", url: "/health" });
    const invalid = await app.inject({ method: "GET", url: "/health", headers: { "x-request-id": "bad id" } });
    expect(missing.headers["x-request-id"]).toMatch(uuid);
    expect(invalid.headers["x-request-id"]).toMatch(uuid);
  });
});
