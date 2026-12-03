import { describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import { testEnv } from "./helpers.js";

describe.each(["development", "production"] as const)("500 handling in %s", (nodeEnv) => {
  it("never leaks message, stack, cause or class name", async () => {
    const app = buildApp({ ...testEnv, NODE_ENV: nodeEnv });
    app.get("/boom", async () => {
      class SecretKindError extends Error {}
      throw new SecretKindError("SENTINEL_INTERNAL_MESSAGE", { cause: "SENTINEL_CAUSE" });
    });
    const res = await app.inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toMatch(/SENTINEL|SecretKindError|stack|at /);
    expect(res.headers["x-request-id"]).toBeTruthy();
  });
});

describe("error responses keep x-request-id", () => {
  it("echoes a valid id on 404", async () => {
    const app = buildApp(testEnv);
    const res = await app.inject({ method: "GET", url: "/nope", headers: { "x-request-id": "trace-1" } });
    expect(res.headers["x-request-id"]).toBe("trace-1");
  });

  it("replaces an id with control characters", async () => {
    const app = buildApp(testEnv);
    const res = await app.inject({ method: "GET", url: "/health", headers: { "x-request-id": 'a"b' } });
    expect(res.headers["x-request-id"]).not.toContain('"');
  });
});

describe("public surface", () => {
  it("does not expose swagger-ui", async () => {
    const res = await buildApp(testEnv).inject({ method: "GET", url: "/docs" });
    expect(res.statusCode).toBe(404);
  });
});

describe("malformed URL", () => {
  it("answers 400 in the contract format without echoing the URL", async () => {
    const app = buildApp(testEnv);
    const res = await app.inject({ method: "GET", url: "/SENTINEL%E0%A4%A" });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ code: "BAD_REQUEST", message: "Requisição inválida." });
    expect(res.headers["x-request-id"]).toBeTruthy();
  });
});
