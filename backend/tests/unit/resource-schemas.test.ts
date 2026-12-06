import { describe, expect, it } from "vitest";
import { multilineTextSchema, singleLineTextSchema } from "../../src/schemas/common.js";
import {
  catalogQuerySchema,
  catalogSchema,
  createResourceBodySchema,
  managedCoordinationListSchema,
  resourceParamsSchema,
  updateResourceBodySchema,
  updateResourceStatusBodySchema,
} from "../../src/schemas/resources.js";

const valid = { coordinationId: "c1", name: "Laboratório 2", description: "Sala de informática", operationalStatus: "AVAILABLE" };

describe("createResourceBodySchema", () => {
  it("trims name and description and accepts the three statuses", () => {
    expect(createResourceBodySchema.parse({ ...valid, name: "  Lab  ", description: "  Sala  " })).toMatchObject({
      name: "Lab",
      description: "Sala",
    });
    for (const operationalStatus of ["AVAILABLE", "IN_MAINTENANCE", "BROKEN"]) {
      expect(createResourceBodySchema.safeParse({ ...valid, operationalStatus }).success).toBe(true);
    }
  });

  it.each([
    ["name too short", { name: "x" }],
    ["blank name", { name: "   " }],
    ["name too long", { name: "n".repeat(101) }],
    ["description too short", { description: "d" }],
    ["description too long", { description: "d".repeat(1001) }],
    ["unknown status", { operationalStatus: "INVALID" }],
    ["lowercase status", { operationalStatus: "broken" }],
    ["empty coordinationId", { coordinationId: "" }],
    ["coordinationId with a slash", { coordinationId: "a/b" }],
    ["description as a file-like object", { description: { name: "x.txt" } }],
    ["extra key id", { id: "x" }],
    ["extra key isActive", { isActive: false }],
  ])("refuses %s", (_label, override) => {
    expect(createResourceBodySchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });

  it("accepts the limits: 2 and 100 in the name, 2 and 1000 in the description", () => {
    expect(createResourceBodySchema.safeParse({ ...valid, name: "ab", description: "cd" }).success).toBe(true);
    expect(createResourceBodySchema.safeParse({ ...valid, name: "n".repeat(100), description: "d".repeat(1000) }).success).toBe(true);
  });

  it.each(["a\nb", "a\u0000b", "a​b", "a‮b", "a\tb", "a\u0085b"])("refuses a name with %j", (name) => {
    expect(createResourceBodySchema.safeParse({ ...valid, name }).success).toBe(false);
  });
});

describe("description is multiline text", () => {
  it("accepts line breaks, carriage returns and tabs inside", () => {
    const description = "Linha 1\nLinha 2\r\nLinha 3\tcom tab";
    expect(createResourceBodySchema.parse({ ...valid, description }).description).toBe(description);
  });

  it.each(["a\u0000b", "a​b", "a‮b", "a⁦b", "a\u0085b", "a\u001Bb", "a﻿b", "a\u007Fb"])(
    "refuses %j (NUL, zero-width, bidi, other controls)",
    (description) => {
      expect(createResourceBodySchema.safeParse({ ...valid, description }).success).toBe(false);
    },
  );

  it("trims surrounding line breaks before measuring", () => {
    expect(multilineTextSchema(2, 10).safeParse("\n\n a \n").success).toBe(false);
    expect(multilineTextSchema(2, 10).parse("\n ab \n")).toBe("ab");
  });
});

describe("shared text helpers keep the coordination behavior", () => {
  it("singleLineTextSchema refuses what multilineTextSchema allows", () => {
    for (const text of ["a\nb", "a\rb", "a\tb"]) {
      expect(singleLineTextSchema(2, 10).safeParse(text).success).toBe(false);
      expect(multilineTextSchema(2, 10).safeParse(text).success).toBe(true);
    }
  });
});

describe("other inputs", () => {
  it("PATCH body is strict: only name and description (coordinationId, id, status are refused)", () => {
    expect(updateResourceBodySchema.safeParse({ name: "Lab", description: "Sala" }).success).toBe(true);
    for (const extra of [{ coordinationId: "c2" }, { id: "x" }, { operationalStatus: "BROKEN" }]) {
      expect(updateResourceBodySchema.safeParse({ name: "Lab", description: "Sala", ...extra }).success).toBe(false);
    }
  });

  it("status body takes only the enum", () => {
    expect(updateResourceStatusBodySchema.safeParse({ operationalStatus: "IN_MAINTENANCE" }).success).toBe(true);
    for (const body of [{}, { operationalStatus: "OK" }, { operationalStatus: "BROKEN", name: "x" }]) {
      expect(updateResourceStatusBodySchema.safeParse(body).success).toBe(false);
    }
  });

  it("params use idSchema", () => {
    expect(resourceParamsSchema.safeParse({ resourceId: "abc_-1" }).success).toBe(true);
    for (const resourceId of ["", "a".repeat(129), "../x", "a b", "a.b"]) {
      expect(resourceParamsSchema.safeParse({ resourceId }).success).toBe(false);
    }
  });

  it("catalog query: both filters optional, strict, validated", () => {
    expect(catalogQuerySchema.parse({})).toEqual({});
    expect(catalogQuerySchema.parse({ coordinationId: "c1", operationalStatus: "BROKEN" })).toEqual({
      coordinationId: "c1",
      operationalStatus: "BROKEN",
    });
    for (const query of [{ operationalStatus: "x" }, { coordinationId: "" }, { coordinationId: "a/b" }, { page: "1" }]) {
      expect(catalogQuerySchema.safeParse(query).success).toBe(false);
    }
  });
});

describe("output schemas strip extra fields", () => {
  it("keeps only the contract fields of catalog and managed lists", () => {
    const resource = { id: "r", coordinationId: "c", name: "n", description: "d", operationalStatus: "BROKEN", secret: "x" };
    const catalog = catalogSchema.parse({
      coordinations: [{ id: "c", name: "C", managers: ["x"] }],
      resources: [{ ...resource, coordinationName: "C", bookings: [1] }],
      extra: 1,
    });
    expect(catalog).toEqual({
      coordinations: [{ id: "c", name: "C" }],
      resources: [{ id: "r", coordinationId: "c", name: "n", description: "d", operationalStatus: "BROKEN", coordinationName: "C" }],
    });
    expect(managedCoordinationListSchema.parse([{ coordination: { id: "c", name: "C", x: 1 }, resources: [resource] }])).toEqual([
      { coordination: { id: "c", name: "C" }, resources: [{ id: "r", coordinationId: "c", name: "n", description: "d", operationalStatus: "BROKEN" }] },
    ]);
  });
});
