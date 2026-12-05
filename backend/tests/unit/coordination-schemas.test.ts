import { describe, expect, it } from "vitest";
import {
  coordinationBodySchema,
  coordinationListSchema,
  coordinationNameSchema,
  managerCandidateListSchema,
  managerCandidatesQuerySchema,
  managerParamsSchema,
} from "../../src/schemas/coordinations.js";

describe("coordinationNameSchema", () => {
  it("trims and accepts 2–100 visible characters", () => {
    expect(coordinationNameSchema.parse("  Design  ")).toBe("Design");
    expect(coordinationNameSchema.parse("Ci")).toBe("Ci");
    expect(coordinationNameSchema.parse("x".repeat(100))).toHaveLength(100);
    expect(coordinationNameSchema.parse("Coordenação de Educação Física — Câmpus")).toBeTruthy();
  });

  it.each(["", " ", "x", "x".repeat(101), "a\nb", "a\u0000b", "a\u200Bb", "a\u202Eb", "a\tb", "a\uFEFFb", "a\u0085b"])(
    "refuses %j",
    (name) => {
      expect(coordinationNameSchema.safeParse(name).success).toBe(false);
    },
  );
});

describe("input schemas are strict", () => {
  it("refuses unknown keys in the body (no mass assignment of isActive or id)", () => {
    expect(coordinationBodySchema.safeParse({ name: "Design", isActive: false }).success).toBe(false);
    expect(coordinationBodySchema.safeParse({ name: "Design", id: "x" }).success).toBe(false);
    expect(coordinationBodySchema.safeParse({ name: "Design" }).success).toBe(true);
  });

  it("validates params with idSchema", () => {
    expect(managerParamsSchema.safeParse({ coordinationId: "abc", userId: "def" }).success).toBe(true);
    for (const bad of ["../x", "", "a".repeat(129), "a b"]) {
      expect(managerParamsSchema.safeParse({ coordinationId: bad, userId: "def" }).success).toBe(false);
      expect(managerParamsSchema.safeParse({ coordinationId: "abc", userId: bad }).success).toBe(false);
    }
  });

  it("validates the candidate query: trim, 2–100, no control or invisible characters", () => {
    expect(managerCandidatesQuerySchema.parse({ q: "  ana " })).toEqual({ q: "ana" });
    for (const q of ["", "a", " a ", "x".repeat(101), "a\nb", "a\u0000b", "a\u200Bb"]) {
      expect(managerCandidatesQuerySchema.safeParse({ q }).success).toBe(false);
    }
    expect(managerCandidatesQuerySchema.safeParse({ q: "ana", extra: "1" }).success).toBe(false);
  });
});

describe("output schemas strip extra fields", () => {
  it("keeps only id, name and email of managers and candidates", () => {
    const person = { id: "u1", name: "Ana", email: "a@ufpe.br", isAdmin: true, image: "x", emailVerified: true };
    expect(managerCandidateListSchema.parse([person])).toEqual([{ id: "u1", name: "Ana", email: "a@ufpe.br" }]);
    const [coordination] = coordinationListSchema.parse([
      { id: "c1", name: "D", isActive: true, resourceCount: 2, managers: [person], secret: "x" },
    ]);
    expect(coordination).toEqual({
      id: "c1",
      name: "D",
      isActive: true,
      resourceCount: 2,
      managers: [{ id: "u1", name: "Ana", email: "a@ufpe.br" }],
    });
  });
});
