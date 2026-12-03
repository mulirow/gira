import { describe, expect, it } from "vitest";
import { buildTestApp } from "./helpers.js";

describe("GET /openapi.json", () => {
  it("serves an OpenAPI 3.1 document with /health and without servers", async () => {
    const app = buildTestApp();
    const res = await app.inject({ method: "GET", url: "/openapi.json" });
    const doc = res.json();
    expect(res.statusCode).toBe(200);
    expect(doc.openapi).toMatch(/^3\.1/);
    expect(doc.info.title).toBe("Gira API");
    expect(doc.paths["/health"]).toBeDefined();
    expect(doc.paths["/openapi.json"]).toBeUndefined();
    expect(doc.servers).toBeUndefined();
  });
});
