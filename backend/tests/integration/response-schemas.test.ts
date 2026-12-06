import { Writable } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import { disconnectTestPrisma } from "../support/database.js";
import { errorResponseSchema } from "../../src/schemas/common.js";
import { meResponseSchema } from "../../src/schemas/me.js";
import { buildTestApp, testEnv } from "./helpers.js";

afterAll(disconnectTestPrisma);

const profile = {
  id: "u1",
  name: "Ana",
  email: "ana@ufpe.br",
  image: null,
  isAdmin: false,
  managedCoordinationIds: [],
};

describe("response schemas are allowlists", () => {
  it("drops fields outside meResponseSchema from the body", async () => {
    const app = buildTestApp();
    app.get("/test/me", { schema: { response: { 200: meResponseSchema } } }, async () => ({
      ...profile,
      token: "SENTINEL_TOKEN",
      isAdminOverride: true,
    }));
    const res = await app.inject({ method: "GET", url: "/test/me" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(profile);
    expect(res.body).not.toContain("SENTINEL_TOKEN");
  });

  it("drops stack and cause from an error body declared with errorResponseSchema", async () => {
    const app = buildTestApp();
    app.get("/test/err", { schema: { response: { 401: errorResponseSchema } } }, async (_request, reply) =>
      reply.status(401).send({ code: "UNAUTHENTICATED", message: "m", stack: "at SENTINEL_STACK", cause: "SENTINEL_CAUSE" } as never),
    );
    const res = await app.inject({ method: "GET", url: "/test/err" });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: "UNAUTHENTICATED", message: "m" });
  });

  it("answers a generic 500 when the handler returns an invalid shape, without leaking the data to body or log", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildTestApp({ env: { ...testEnv, LOG_LEVEL: "info" }, logStream });
    app.get("/test/bad", { schema: { response: { 200: meResponseSchema } } }, async () => ({ email: "SENTINELA@ufpe.br" }) as never);

    const res = await app.inject({ method: "GET", url: "/test/bad" });

    expect(res.statusCode).toBe(500);
    expect(res.json().code).toBe("INTERNAL_ERROR");
    expect(res.body).not.toContain("SENTINELA");
    expect(lines.join("")).not.toContain("SENTINELA");
  });
});
