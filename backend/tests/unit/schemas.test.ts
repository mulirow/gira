import { describe, expect, it } from "vitest";
import { errorResponseSchema, idSchema } from "../../src/schemas/common.js";
import { healthStatusSchema } from "../../src/schemas/health.js";
import { meResponseSchema } from "../../src/schemas/me.js";

const profile = {
  id: "u1",
  name: "Ana",
  email: "ana@ufpe.br",
  image: null,
  isAdmin: false,
  managedCoordinationIds: ["c1"],
};

describe("errorResponseSchema", () => {
  it("accepts a body with and without details", () => {
    expect(errorResponseSchema.safeParse({ code: "X", message: "m" }).success).toBe(true);
    expect(
      errorResponseSchema.safeParse({ code: "X", message: "m", details: [{ path: "a.b", message: "inválido" }] }).success,
    ).toBe(true);
  });

  it.each([{ message: "m" }, { code: "X" }, { code: "X", message: "m", details: [{ path: "a" }] }, {}])(
    "refuses %j",
    (body) => {
      expect(errorResponseSchema.safeParse(body).success).toBe(false);
    },
  );

  it("strips fields outside the contract (stack, cause)", () => {
    const parsed = errorResponseSchema.parse({ code: "X", message: "m", stack: "at secret()", cause: new Error("x") });
    expect(parsed).toEqual({ code: "X", message: "m" });
    expect(Object.keys(parsed)).not.toContain("stack");
  });

  it("strips extra fields inside details", () => {
    const parsed = errorResponseSchema.parse({ code: "X", message: "m", details: [{ path: "a", message: "b", input: "SEGREDO" }] });
    expect(JSON.stringify(parsed)).not.toContain("SEGREDO");
  });
});

describe("idSchema", () => {
  it.each(["cmx7ynr6q0001c0lq53rzd87t", "0c5f6955-5631-4efa-b312-f55a1c2b3d4e", "a".repeat(32), "gestor_1-A", "a".repeat(128)])(
    "accepts %s",
    (id) => {
      expect(idSchema.safeParse(id).success).toBe(true);
    },
  );

  it("trims surrounding spaces", () => {
    expect(idSchema.parse("  abc123  ")).toBe("abc123");
  });

  it.each(["", "   ", "a".repeat(129), "a\u0000b", "../x", "a b", "é", "a/b", "a\nb", "a.b"])("refuses %j", (id) => {
    expect(idSchema.safeParse(id).success).toBe(false);
  });
});

describe("meResponseSchema", () => {
  it("accepts image: null and a string image", () => {
    expect(meResponseSchema.safeParse(profile).success).toBe(true);
    expect(meResponseSchema.safeParse({ ...profile, image: "https://example.com/a.png" }).success).toBe(true);
  });

  it("refuses an undefined image", () => {
    expect(meResponseSchema.safeParse({ ...profile, image: undefined }).success).toBe(false);
  });

  it("drops keys that are not part of the contract", () => {
    const parsed = meResponseSchema.parse({ ...profile, token: "x", isAdminOverride: true });
    expect(parsed).toEqual(profile);
    expect(Object.keys(parsed)).not.toContain("token");
    expect(Object.keys(parsed)).not.toContain("isAdminOverride");
  });
});

describe("healthStatusSchema", () => {
  it("only allows { status: 'ok' } and strips extras (version, env, uptime)", () => {
    expect(healthStatusSchema.parse({ status: "ok", version: "1", uptime: 3 })).toEqual({ status: "ok" });
    expect(healthStatusSchema.safeParse({ status: "down" }).success).toBe(false);
  });
});
