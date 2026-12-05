import { Writable } from "node:stream";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createSessionFactory, createUser } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { buildTestApp, testEnv } from "./helpers.js";

const prisma = getTestPrisma();

beforeEach(() => resetDatabase(prisma));
afterAll(disconnectTestPrisma);

async function login(userId: string) {
  const sessions = await createSessionFactory(prisma);
  return sessions.login({ userId });
}

describe("GET /api/me", () => {
  it("returns the logged user with isAdmin and the managed coordination ids", async () => {
    const user = await createUser(prisma, { isAdmin: true });
    const [a, b] = await Promise.all([
      prisma.coordination.create({ data: { name: "Coordenação A" } }),
      prisma.coordination.create({ data: { name: "Coordenação B" } }),
    ]);
    await prisma.coordination.create({ data: { name: "Coordenação C" } });
    await prisma.coordinationManager.createMany({
      data: [{ coordinationId: a.id, managerId: user.id }, { coordinationId: b.id, managerId: user.id }],
    });
    const session = await login(user.id);

    const res = await buildTestApp().inject({ method: "GET", url: "/api/me", headers: { cookie: session.headers.get("cookie") ?? "" } });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      id: user.id,
      name: user.name,
      email: user.email,
      image: null,
      isAdmin: true,
      managedCoordinationIds: [a.id, b.id].sort(),
    });
  });

  it("returns isAdmin false and no coordinations for a regular user", async () => {
    const user = await createUser(prisma);
    const session = await login(user.id);
    const res = await buildTestApp().inject({ method: "GET", url: "/api/me", headers: { cookie: session.headers.get("cookie") ?? "" } });
    expect(res.json()).toMatchObject({ isAdmin: false, managedCoordinationIds: [] });
  });

  it("ignores any user id sent by the client", async () => {
    const user = await createUser(prisma);
    const other = await createUser(prisma, { isAdmin: true });
    const session = await login(user.id);
    const res = await buildTestApp().inject({
      method: "GET",
      url: `/api/me?id=${other.id}&userId=${other.id}`,
      headers: { cookie: session.headers.get("cookie") ?? "", "x-user-id": other.id },
    });
    expect(res.json()).toMatchObject({ id: user.id, isAdmin: false });
  });

  it("answers 401 in the contract format without a session", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: "/api/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: "UNAUTHENTICATED", message: "Faça login para continuar." });
  });

  it("answers 401 with a tampered session cookie", async () => {
    const user = await createUser(prisma);
    const session = await login(user.id);
    const cookie = (session.headers.get("cookie") ?? "").replace(/=([^;]{3})/, "=XXX");
    const res = await buildTestApp().inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(res.statusCode).toBe(401);
  });

  it("answers 401 with an expired session", async () => {
    const user = await createUser(prisma);
    const session = await login(user.id);
    await prisma.session.update({ where: { token: session.token }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    const res = await buildTestApp().inject({ method: "GET", url: "/api/me", headers: { cookie: session.headers.get("cookie") ?? "" } });
    expect(res.statusCode).toBe(401);
  });

  it("answers 401 before any validation, even with a junk query string and an invalid cookie", async () => {
    const res = await buildTestApp().inject({
      method: "GET",
      url: "/api/me?x=%00&y[]=1",
      headers: { cookie: "better-auth.session_token=lixo.lixo" },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("never answers 500 for a very long path under the /api/auth wildcard", async () => {
    const res = await buildTestApp().inject({ method: "GET", url: `/api/auth/${"a".repeat(300)}/${"b".repeat(300)}` });

    expect([400, 404]).toContain(res.statusCode);
  });

  it("answers 401 right after the session is revoked in the database", async () => {
    const user = await createUser(prisma);
    const session = await login(user.id);
    const app = buildTestApp();
    const headers = { cookie: session.headers.get("cookie") ?? "" };
    expect((await app.inject({ method: "GET", url: "/api/me", headers })).statusCode).toBe(200);
    await prisma.session.delete({ where: { token: session.token } });
    expect((await app.inject({ method: "GET", url: "/api/me", headers })).statusCode).toBe(401);
  });

  it("logs the internal userId (and not the e-mail) for authenticated requests", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const user = await createUser(prisma);
    const session = await login(user.id);
    const app = buildTestApp({ env: { ...testEnv, LOG_LEVEL: "info" }, logStream });

    await app.inject({ method: "GET", url: "/api/me", headers: { cookie: session.headers.get("cookie") ?? "" } });

    const logs = lines.join("");
    expect(logs).toContain(`"userId":"${user.id}"`);
    expect(logs).not.toContain(user.email);
    expect(logs).not.toContain(session.token);
  });
});
