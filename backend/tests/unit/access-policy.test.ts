import { describe, expect, it } from "vitest";
import { DomainError } from "../../src/lib/errors.js";
import { assertAdmin, assertCoordinationManager } from "../../src/policies/access-policy.js";

const forbidden = { code: "FORBIDDEN", statusCode: 403, message: "Você não tem permissão para esta ação." };
const user = { userId: "u1", isAdmin: false };
const admin = { userId: "u2", isAdmin: true };

describe("assertAdmin", () => {
  it("allows admins", () => {
    expect(() => assertAdmin(admin)).not.toThrow();
  });

  it("refuses non-admins with FORBIDDEN (403)", () => {
    expect(() => assertAdmin(user)).toThrow(DomainError);
    expect(() => assertAdmin(user)).toThrow(expect.objectContaining(forbidden));
  });
});

describe("assertCoordinationManager", () => {
  it("allows a manager of that coordination", () => {
    expect(() => assertCoordinationManager(user, ["c1", "c2"], "c2")).not.toThrow();
  });

  it("refuses a manager of other coordinations", () => {
    expect(() => assertCoordinationManager(user, ["c1"], "c2")).toThrow(expect.objectContaining(forbidden));
  });

  it("denies by default when the list is empty", () => {
    expect(() => assertCoordinationManager(user, [], "c1")).toThrow(expect.objectContaining(forbidden));
  });

  it("does not let admins bypass the ownership check", () => {
    expect(() => assertCoordinationManager(admin, [], "c1")).toThrow(expect.objectContaining(forbidden));
  });
});
