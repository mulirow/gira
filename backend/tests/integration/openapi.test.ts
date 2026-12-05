import { afterAll, describe, expect, it } from "vitest";
import { disconnectTestPrisma } from "../support/database.js";
import { buildTestApp } from "./helpers.js";

afterAll(disconnectTestPrisma);

async function getDocument() {
  const res = await buildTestApp().inject({ method: "GET", url: "/openapi.json" });
  expect(res.statusCode).toBe(200);
  return res.json();
}

describe("GET /openapi.json", () => {
  it("serves an OpenAPI 3.1 document with /health and without servers", async () => {
    const doc = await getDocument();
    expect(doc.openapi).toMatch(/^3\.1/);
    expect(doc.info.title).toBe("Gira API");
    expect(doc.paths["/health"]).toBeDefined();
    expect(doc.paths["/openapi.json"]).toBeUndefined();
    expect(doc.servers).toBeUndefined();
  });

  it("documents exactly the public paths and hides /api/auth/* and /openapi.json", async () => {
    const doc = await getDocument();
    expect(Object.keys(doc.paths).sort()).toEqual([
      "/api/admin/coordinations",
      "/api/admin/coordinations/{coordinationId}",
      "/api/admin/coordinations/{coordinationId}/archive",
      "/api/admin/coordinations/{coordinationId}/manager-candidates",
      "/api/admin/coordinations/{coordinationId}/managers/{userId}",
      "/api/admin/coordinations/{coordinationId}/restore",
      "/api/me",
      "/health",
      "/health/ready",
    ]);
  });

  it("documents the 9 admin coordination operations, tagged and with ErrorResponse refs", async () => {
    const doc = await getDocument();
    const base = "/api/admin/coordinations";
    const operations = [
      ["get", base],
      ["post", base],
      ["patch", `${base}/{coordinationId}`],
      ["delete", `${base}/{coordinationId}`],
      ["post", `${base}/{coordinationId}/archive`],
      ["post", `${base}/{coordinationId}/restore`],
      ["get", `${base}/{coordinationId}/manager-candidates`],
      ["put", `${base}/{coordinationId}/managers/{userId}`],
      ["delete", `${base}/{coordinationId}/managers/{userId}`],
    ] as const;
    const ref = { $ref: "#/components/schemas/ErrorResponse" };
    for (const [method, path] of operations) {
      const operation = doc.paths[path][method];
      expect(operation, `${method} ${path}`).toBeDefined();
      expect(operation.tags).toEqual(["admin-coordinations"]);
      expect(operation.responses["401"].content["application/json"].schema).toEqual(ref);
      expect(operation.responses["403"].content["application/json"].schema).toEqual(ref);
    }
    expect(doc.paths[base].post.responses["409"].content["application/json"].schema).toEqual(ref);
  });

  it("registers ErrorResponse as a component", async () => {
    const doc = await getDocument();
    const component = doc.components.schemas.ErrorResponse;
    expect(component).toBeDefined();
    expect(Object.keys(component.properties).sort()).toEqual(["code", "details", "message"]);
    expect(component.required).toEqual(["code", "message"]);
  });

  it("references ErrorResponse (not an inline schema) in the 401 of /api/me and the 503 of /health/ready", async () => {
    const doc = await getDocument();
    const ref = { $ref: "#/components/schemas/ErrorResponse" };
    expect(doc.paths["/api/me"].get.responses["401"].content["application/json"].schema).toEqual(ref);
    expect(doc.paths["/health/ready"].get.responses["503"].content["application/json"].schema).toEqual(ref);
  });

  it("adds no component besides ErrorResponse (and the input twin zod generates for it)", async () => {
    const doc = await getDocument();
    expect(Object.keys(doc.components.schemas).sort()).toEqual(["ErrorResponse", "ErrorResponseInput"]);
  });

  it("carries no examples or descriptions with real data", async () => {
    const text = JSON.stringify(await getDocument());
    expect(text).not.toMatch(/"example"|"examples"|@ufpe\.br|localhost/);
  });
});
