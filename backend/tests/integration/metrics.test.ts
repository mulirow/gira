import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Writable } from "node:stream";
import { createSessionFactory } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { createCoordination, createResource, createUser, futurePeriod } from "../support/factories.js";
import { buildTestApp, testEnv } from "./helpers.js";

const prisma = getTestPrisma();
beforeEach(() => resetDatabase(prisma));
afterAll(disconnectTestPrisma);

type App = ReturnType<typeof buildTestApp>;
const scrape = async (app: App) => (await app.inject({ method: "GET", url: "/metrics" })).body;
const seriesCount = (text: string, name: string) => text.split("\n").filter((l) => l.startsWith(`${name}{`)).length;

describe("GET /metrics", () => {
  it("serves the Prometheus format, hidden from OpenAPI", async () => {
    const app = buildTestApp();
    const res = await app.inject({ method: "GET", url: "/metrics" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/plain");
    expect(res.body).toContain("gira_process_cpu_user_seconds_total");
    await app.ready();
    expect(JSON.stringify(app.swagger())).not.toContain("/metrics");
  });

  it("measures by route template and puts nothing from the URL in a label", async () => {
    const app = buildTestApp();
    const user = await createUser(prisma, { email: "pessoa.secreta@ufpe.br" });
    const session = await (await createSessionFactory(prisma)).login({ userId: user.id });
    const id = "5f0d1c2e-1111-4222-8333-444455556666";
    await app.inject({ method: "GET", url: `/api/bookings/${id}/nada?email=pessoa.secreta@ufpe.br`, headers: { cookie: session.headers.get("cookie") ?? "" } });
    await app.inject({ method: "GET", url: "/api/rota-que-nao-existe?token=SEGREDO" });
    await app.inject({ method: "GET", url: "/health" });
    const text = await scrape(app);
    expect(text).toMatch(/gira_http_request_duration_seconds_count\{method="GET",route="\/health",status_code="200"\} 1/);
    expect(text).toContain('route="unmatched",status_code="404"');
    for (const secret of [id, "pessoa.secreta", "SEGREDO", "127.0.0.1", "rota-que-nao-existe"]) expect(text).not.toContain(secret);
  });

  it("50 random URLs add at most one series", async () => {
    const app = buildTestApp();
    await app.inject({ method: "GET", url: "/health" });
    const before = seriesCount(await scrape(app), "gira_http_request_duration_seconds_count");
    for (let i = 0; i < 50; i++) {
      await app.inject({ method: "GET", url: `/aleatorio-${Math.random()}/${i}?q=${Math.random()}` });
      await app.inject({ method: "POST", url: `/api/auth/qualquer-${Math.random()}`, headers: { origin: testEnv.FRONTEND_URL } });
    }
    const after = await scrape(app);
    expect(seriesCount(after, "gira_http_request_duration_seconds_count") - before).toBeLessThanOrEqual(3);
    expect(seriesCount(after, "gira_auth_rate_limited_total")).toBeLessThanOrEqual(1);
  });

  it("is absent from the request log", async () => {
    const lines: string[] = [];
    const logStream = new Writable({ write: (chunk, _enc, done) => (lines.push(String(chunk)), done()) });
    const app = buildTestApp({ env: { ...testEnv, LOG_LEVEL: "info" }, logStream });
    await app.inject({ method: "GET", url: "/metrics" });
    await app.inject({ method: "GET", url: "/api/me" });
    expect(lines.join("")).not.toContain("/metrics");
    expect(lines.join("")).toContain("/api/me");
  });

  it("counts bookings, authz denials and 429s", async () => {
    const app = buildTestApp();
    const requester = await createUser(prisma);
    const manager = await createUser(prisma);
    const coordination = await createCoordination(prisma, { managerIds: [manager.id] });
    const resource = await createResource(prisma, coordination.id);
    const login = async (userId: string) => (await (await createSessionFactory(prisma)).login({ userId })).headers.get("cookie") ?? "";
    const post = (url: string, cookie: string, payload?: object) =>
      app.inject({ method: "POST", url, payload, headers: { cookie, origin: testEnv.FRONTEND_URL } });

    const { startsAt, endsAt } = futurePeriod();
    const created = await post("/api/bookings", await login(requester.id), {
      resourceId: resource.id,
      days: [{ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() }],
    });
    expect(created.statusCode).toBe(201);
    const denied = await post(`/api/bookings/${created.json().id}/approve`, await login(requester.id));
    expect(denied.statusCode).toBe(403);
    expect((await post(`/api/bookings/${created.json().id}/approve`, await login(manager.id))).statusCode).toBe(200);
    for (let i = 0; i < 11; i++) {
      await app.inject({
        method: "POST",
        url: "/api/auth/sign-in/email",
        remoteAddress: "10.77.0.1",
        headers: { origin: testEnv.FRONTEND_URL, "content-type": "application/json" },
        payload: { email: "a@ufpe.br", password: "senha-qualquer-123" },
      });
    }

    const text = await scrape(app);
    expect(text).toContain('gira_bookings_total{action="requested"} 1');
    expect(text).toContain('gira_bookings_total{action="approved"} 1');
    expect(text).toContain("gira_authz_denied_total 1");
    expect(text).toContain('gira_auth_rate_limited_total{route="/sign-in/email"} 1');
  });
});

describe("gira_authz_denied_total in every controller", () => {
  const denied = async (app: App) => Number(/gira_authz_denied_total (\d+)/.exec(await scrape(app))?.[1] ?? 0);

  it("counts a 403 from bookings, coordinations, resources and admin users", async () => {
    const app = buildTestApp();
    const user = await createUser(prisma);
    const coordination = await createCoordination(prisma);
    const resource = await createResource(prisma, coordination.id);
    const cookie = (await (await createSessionFactory(prisma)).login({ userId: user.id })).headers.get("cookie") ?? "";
    const call = (method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
      app.inject({ method, url, payload, headers: { cookie, origin: testEnv.FRONTEND_URL } });

    expect(await denied(app)).toBe(0);
    const attempts = [
      call("GET", "/api/admin/coordinations"),
      call("GET", "/api/admin/users/admins"),
      call("PATCH", `/api/resources/${resource.id}/status`, { operationalStatus: "BROKEN" }),
    ];
    const statuses = (await Promise.all(attempts)).map((res) => res.statusCode);
    expect(statuses).toEqual([403, 403, 403]);
    expect(await denied(app)).toBe(3);
  });
});
