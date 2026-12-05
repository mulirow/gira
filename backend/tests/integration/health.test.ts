import { Writable } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "../../src/repositories/prisma-client.js";
import { disconnectTestPrisma } from "../support/database.js";
import { buildTestApp, testEnv } from "./helpers.js";

afterAll(disconnectTestPrisma);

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

describe("GET /health/ready", () => {
  it("returns 200 when the database is up", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("returns 503 without leaking the connection string, in the body or in the logs", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const prisma = createPrismaClient("postgresql://u:SENHA_SENTINELA@127.0.0.1:1/x");
    const app = buildTestApp({ env: { ...testEnv, LOG_LEVEL: "info" }, prisma, logStream });

    const res = await app.inject({ method: "GET", url: "/health/ready" });
    await prisma.$disconnect();

    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ code: "DATABASE_UNAVAILABLE", message: "Serviço temporariamente indisponível." });
    expect(res.body).not.toContain("SENHA_SENTINELA");
    const logs = lines.join("");
    expect(logs).toContain("domain_error");
    expect(logs).not.toContain("SENHA_SENTINELA");
    expect(logs).not.toContain("127.0.0.1:1");
  });

  it("is listed in the OpenAPI document", async () => {
    const doc = (await buildTestApp().inject({ method: "GET", url: "/openapi.json" })).json();
    expect(doc.paths["/health/ready"]).toBeDefined();
  });
});
