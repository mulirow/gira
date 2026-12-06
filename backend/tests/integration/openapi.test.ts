import { afterAll, describe, expect, it } from "vitest";
import { disconnectTestPrisma } from "../support/database.js";
import { buildTestApp, testEnv } from "./helpers.js";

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
      "/api/admin/users",
      "/api/admin/users/admins",
      "/api/admin/users/{userId}/admin",
      "/api/bookings",
      "/api/bookings/mine",
      "/api/bookings/review",
      "/api/bookings/{bookingId}/approve",
      "/api/bookings/{bookingId}/cancel",
      "/api/bookings/{bookingId}/manager-cancel",
      "/api/bookings/{bookingId}/reject",
      "/api/me",
      "/api/resources",
      "/api/resources/managed",
      "/api/resources/{resourceId}",
      "/api/resources/{resourceId}/bookings",
      "/api/resources/{resourceId}/status",
      "/health",
      "/health/ready",
    ]);
  });

  it("documents the 6 resource operations, tagged and with ErrorResponse refs", async () => {
    const doc = await getDocument();
    const operations = [
      ["get", "/api/resources"],
      ["get", "/api/resources/managed"],
      ["post", "/api/resources"],
      ["patch", "/api/resources/{resourceId}"],
      ["patch", "/api/resources/{resourceId}/status"],
      ["delete", "/api/resources/{resourceId}"],
    ] as const;
    const ref = { $ref: "#/components/schemas/ErrorResponse" };
    for (const [method, path] of operations) {
      const operation = doc.paths[path][method];
      expect(operation, `${method} ${path}`).toBeDefined();
      expect(operation.tags).toEqual(["resources"]);
      expect(operation.responses["401"].content["application/json"].schema).toEqual(ref);
    }
    for (const [method, path] of operations.filter(([method]) => method !== "get")) {
      expect(doc.paths[path][method].responses["403"].content["application/json"].schema).toEqual(ref);
    }
    expect(doc.paths["/api/resources"].post.responses["409"].content["application/json"].schema).toEqual(ref);
    expect(doc.paths["/api/resources/{resourceId}"].delete.responses["409"].content["application/json"].schema).toEqual(ref);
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

  it("documents the 8 booking operations, tagged and with ErrorResponse refs", async () => {
    const doc = await getDocument();
    const operations = [
      ["post", "/api/bookings"],
      ["get", "/api/bookings/mine"],
      ["get", "/api/bookings/review"],
      ["post", "/api/bookings/{bookingId}/cancel"],
      ["post", "/api/bookings/{bookingId}/approve"],
      ["post", "/api/bookings/{bookingId}/reject"],
      ["post", "/api/bookings/{bookingId}/manager-cancel"],
      ["get", "/api/resources/{resourceId}/bookings"],
    ] as const;
    const ref = { $ref: "#/components/schemas/ErrorResponse" };
    for (const [method, path] of operations) {
      const operation = doc.paths[path][method];
      expect(operation, `${method} ${path}`).toBeDefined();
      expect(operation.tags).toEqual(["bookings"]);
      expect(operation.responses["401"].content["application/json"].schema).toEqual(ref);
    }
    for (const action of ["approve", "reject", "manager-cancel"]) {
      expect(doc.paths[`/api/bookings/{bookingId}/${action}`].post.responses["403"].content["application/json"].schema).toEqual(ref);
    }
    const created = doc.paths["/api/bookings"].post.responses["201"].content["application/json"].schema;
    expect(created.properties.startsAt).toMatchObject({ type: "string" });
    expect(created.properties).not.toHaveProperty("userId");
  });

  it("documents the body of approve, cancel and manager-cancel as optional, and reject's as required", async () => {
    const doc = await getDocument();
    for (const action of ["approve", "cancel", "manager-cancel"]) {
      const body = doc.paths[`/api/bookings/{bookingId}/${action}`].post.requestBody;
      expect(body.required, action).toBe(false);
      expect(body.content["application/json"].schema).toEqual({ type: "object", properties: {}, additionalProperties: false });
    }
    expect(doc.paths["/api/bookings/{bookingId}/reject"].post.requestBody.required).toBe(true);
  });

  it("documents the 4 admin user operations, tagged, with the role body optional", async () => {
    const doc = await getDocument();
    const operations = [
      ["get", "/api/admin/users/admins"],
      ["get", "/api/admin/users"],
      ["put", "/api/admin/users/{userId}/admin"],
      ["delete", "/api/admin/users/{userId}/admin"],
    ] as const;
    const ref = { $ref: "#/components/schemas/ErrorResponse" };
    for (const [method, path] of operations) {
      const operation = doc.paths[path][method];
      expect(operation, `${method} ${path}`).toBeDefined();
      expect(operation.tags).toEqual(["admin-users"]);
      expect(operation.responses["401"].content["application/json"].schema).toEqual(ref);
      expect(operation.responses["403"].content["application/json"].schema).toEqual(ref);
    }
    expect(doc.paths["/api/admin/users/{userId}/admin"].put.requestBody.required).toBe(false);
    expect(doc.paths["/api/admin/users/{userId}/admin"].delete.requestBody.required).toBe(false);
    expect(doc.paths["/api/admin/users/{userId}/admin"].delete.responses["409"].content["application/json"].schema).toEqual(ref);
    const user = doc.paths["/api/admin/users/{userId}/admin"].put.responses["200"].content["application/json"].schema;
    expect(Object.keys(user.properties).sort()).toEqual(["email", "id", "isAdmin", "name"]);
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

describe("interactive docs (Swagger UI)", () => {
  const docsUrls = ["/docs", "/docs/json", "/docs/yaml", "/docs/static/index.html"];

  it("is served in development, from the package itself (no external assets) and with a CSP", async () => {
    const app = buildTestApp({ env: { ...testEnv, NODE_ENV: "development" } });

    const page = await app.inject({ method: "GET", url: "/docs" });
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toMatch(/text\/html/);
    expect(page.headers["content-security-policy"]).toBeDefined();
    expect(page.body).not.toMatch(/(?:src|href)=["']https?:\/\//);

    const json = await app.inject({ method: "GET", url: "/docs/json" });
    expect(json.statusCode).toBe(200);
    const served = await app.inject({ method: "GET", url: "/openapi.json" });
    expect(Object.keys(json.json().paths).sort()).toEqual(Object.keys(served.json().paths).sort());
  });

  it("the UI does not change /openapi.json (no docs paths, same components)", async () => {
    const development = await buildTestApp({ env: { ...testEnv, NODE_ENV: "development" } }).inject({ method: "GET", url: "/openapi.json" });
    const test = await getDocument();
    expect(development.json()).toEqual(test);
    expect(Object.keys(test.paths).some((path) => path.startsWith("/docs"))).toBe(false);
  });

  it.each(["production", "test"] as const)("answers 404 on every docs URL in %s", async (nodeEnv) => {
    const env =
      nodeEnv === "production"
        ? { ...testEnv, NODE_ENV: nodeEnv, BETTER_AUTH_URL: "https://gira.ufpe.br", FRONTEND_URL: "https://gira.ufpe.br" }
        : { ...testEnv, NODE_ENV: nodeEnv };
    const app = buildTestApp({ env });
    for (const url of docsUrls) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, `${nodeEnv} ${url}`).toBe(404);
    }
    expect((await app.inject({ method: "GET", url: "/openapi.json" })).statusCode).toBe(200);
  });
});
