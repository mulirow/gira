import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DomainError } from "../../src/lib/errors.js";
import { buildTestApp, testEnv } from "./helpers.js";

const fromFrontend = { origin: testEnv.FRONTEND_URL };

function buildErrorApp() {
  const app = buildTestApp();
  app.get("/boom", async () => {
    throw new Error("SENTINEL_INTERNAL_MESSAGE");
  });
  app.get("/domain", async () => {
    throw new DomainError("ROOM_BUSY", 409, "Sala ocupada.");
  });
  app.get("/domain-details", async () => {
    throw new DomainError("DAY_BUSY", 409, "Dia ocupado.", { details: { day: "2031-03-10" }, cause: new Error("SENTINELA_CAUSA") });
  });
  app.get("/domain-details-500", async () => {
    throw new DomainError("BROKEN", 500, "Quebrou.", { details: { day: "2031-03-10" } });
  });
  app.post("/validate", { schema: { body: z.object({ age: z.number() }) } }, async () => ({ ok: true }));
  return app;
}

describe("error handling", () => {
  it("returns 404 in the contract format without reflecting method or URL", async () => {
    const res = await buildErrorApp().inject({ method: "GET", url: "/segredo-na-url" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: "NOT_FOUND", message: "Recurso não encontrado." });
    expect(res.body).not.toContain("segredo-na-url");
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("returns 400 VALIDATION_ERROR with path + message only", async () => {
    const res = await buildErrorApp().inject({ method: "POST", url: "/validate", headers: fromFrontend, payload: { age: "SENTINEL_VALUE" } });
    const body = res.json();
    expect(res.statusCode).toBe(400);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.details).toEqual([{ path: "age", message: expect.any(String) }]);
    expect(res.body).not.toContain("SENTINEL_VALUE");
  });

  it("does not echo unrecognized key names", async () => {
    const app = buildTestApp();
    app.post("/strict", { schema: { body: z.strictObject({ a: z.string() }) } }, async () => ({ ok: true }));
    const res = await app.inject({ method: "POST", url: "/strict", headers: fromFrontend, payload: { a: "x", SENTINEL_KEY: 1 } });
    expect(res.statusCode).toBe(400);
    expect(res.body).not.toContain("SENTINEL_KEY");
  });

  it("maps DomainError to its status and code", async () => {
    const res = await buildErrorApp().inject({ method: "GET", url: "/domain" });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: "ROOM_BUSY", message: "Sala ocupada." });
  });

  it("passes the safe details of a client DomainError, never its cause", async () => {
    const res = await buildErrorApp().inject({ method: "GET", url: "/domain-details" });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: "DAY_BUSY", message: "Dia ocupado.", details: { day: "2031-03-10" } });
    expect(res.body).not.toContain("SENTINELA_CAUSA");
  });

  it("drops the details of a DomainError with status >= 500", async () => {
    const res = await buildErrorApp().inject({ method: "GET", url: "/domain-details-500" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).not.toHaveProperty("details");
  });

  it.each([
    [500, "Erro interno do servidor. Tente novamente mais tarde."],
    [503, "Serviço temporariamente indisponível."],
  ])("keeps the code but replaces the message of DomainError with status %i", async (status, message) => {
    const app = buildTestApp();
    app.get("/x", async () => {
      throw new DomainError("X", status, "SENTINELA");
    });
    const res = await app.inject({ method: "GET", url: "/x" });
    expect(res.statusCode).toBe(status);
    expect(res.json()).toEqual({ code: "X", message });
    expect(res.body).not.toContain("SENTINELA");
  });

  it("returns a generic 500 without leaking the internal error", async () => {
    const res = await buildErrorApp().inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    expect(Object.keys(res.json()).sort()).toEqual(["code", "message"]);
    expect(res.json().code).toBe("INTERNAL_ERROR");
    expect(res.body).not.toMatch(/SENTINEL_INTERNAL_MESSAGE|stack|Error:/);
  });

  it("keeps malformed JSON as 400 without echoing the body", async () => {
    const res = await buildErrorApp().inject({
      method: "POST",
      url: "/validate",
      headers: { ...fromFrontend, "content-type": "application/json" },
      payload: '{"x":SEGREDO',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("BAD_REQUEST");
    expect(res.body).not.toContain("SEGREDO");
  });

  it("returns 415 for unsupported content types", async () => {
    const res = await buildErrorApp().inject({
      method: "POST",
      url: "/validate",
      headers: { ...fromFrontend, "content-type": "application/xml" },
      payload: "SEGREDO",
    });
    expect(res.statusCode).toBe(415);
    expect(res.body).not.toContain("SEGREDO");
  });

  it("returns 413 above the 64 KiB body limit", async () => {
    const res = await buildErrorApp().inject({
      method: "POST",
      url: "/validate",
      headers: { ...fromFrontend, "content-type": "application/json" },
      payload: JSON.stringify({ age: 1, pad: "x".repeat(65 * 1024) }),
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe("PAYLOAD_TOO_LARGE");
  });
});
