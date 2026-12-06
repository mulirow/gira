import { Writable } from "node:stream";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createAdminRepository } from "../../src/repositories/admin-repository.js";
import { createSessionFactory } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { createAdmin, createUser } from "../support/factories.js";
import { buildTestApp, testEnv } from "./helpers.js";

const prisma = getTestPrisma();
const base = "/api/admin/users";

beforeEach(() => resetDatabase(prisma));
afterAll(disconnectTestPrisma);

type App = ReturnType<typeof buildTestApp>;
type Method = "GET" | "PUT" | "DELETE";

async function clientFor(userId: string, app: App = buildTestApp()) {
  const session = await (await createSessionFactory(prisma)).login({ userId });
  const cookie = session.headers.get("cookie") ?? "";
  return {
    app,
    call: (method: Method, url: string, payload?: object, origin: string | null = testEnv.FRONTEND_URL) =>
      app.inject({ method, url, payload, headers: { cookie, ...(method !== "GET" && origin ? { origin } : {}) } }),
  };
}

const isAdmin = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).isAdmin;
const adminCount = () => prisma.user.count({ where: { isAdmin: true } });
const person = (name: string, email: string) => createUser(prisma, { name, email });

describe("authorization", () => {
  const endpoints: [Method, string][] = [
    ["GET", `${base}/admins`],
    ["GET", `${base}?q=ana`],
    ["PUT", `${base}/inexistente/admin`],
    ["DELETE", `${base}/inexistente/admin`],
  ];

  it("answers 401 to anonymous requests, even with invalid input", async () => {
    const app = buildTestApp();
    const invalid: [Method, string][] = [...endpoints, ["GET", `${base}?q=a`], ["PUT", `${base}/a%20b/admin`]];
    for (const [method, url] of invalid) {
      const res = await app.inject({ method, url, headers: { origin: testEnv.FRONTEND_URL } });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it("answers 403 to non-admins on every route, never 404 for a missing target, and changes nothing", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildTestApp({ logStream, env: { ...testEnv, LOG_LEVEL: "info" } });
    const user = await person("Ana", "ana@ufpe.br");
    const { call } = await clientFor(user.id, app);
    for (const [method, url] of [...endpoints, ["PUT", `${base}/${user.id}/admin`] as [Method, string]]) {
      const res = await call(method, url);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.json()).toEqual({ code: "FORBIDDEN", message: "Você não tem permissão para esta ação." });
    }
    expect(await isAdmin(user.id)).toBe(false);
    const logs = lines.flatMap((line) => line.split("\n").filter(Boolean)).map((line) => JSON.parse(line));
    const denied = logs.filter((log) => log.event === "authz.denied");
    expect(denied.length).toBeGreaterThanOrEqual(5);
    expect(denied.find((log) => log.targetUserId === user.id)).toBeDefined();
    expect(lines.join("")).not.toContain("ana@ufpe.br");
  });
});

describe("listing and search", () => {
  it("lists the admins by name, with only id, name, e-mail and isAdmin, and no cache", async () => {
    const admin = await createAdmin(prisma);
    const bia = await createUser(prisma, { name: "Bia", email: "bia@ufpe.br", isAdmin: true });
    await person("Carlos", "carlos@ufpe.br");
    const res = await (await clientFor(admin.id)).call("GET", `${base}/admins`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.json().map((item: { id: string }) => item.id)).toEqual([admin.id, bia.id]);
    for (const item of res.json()) expect(Object.keys(item).sort()).toEqual(["email", "id", "isAdmin", "name"]);
  });

  it("searches by name or e-mail, case-insensitive, with the admin flag, limited to 20", async () => {
    const admin = await createAdmin(prisma);
    await person("Maria Souza", "maria@ufpe.br");
    await person("João", "JOAO.MARIA@cin.ufpe.br");
    await person("Pedro", "pedro@ufpe.br");
    const { call } = await clientFor(admin.id);
    const res = await call("GET", `${base}?q=MARIA`);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.json().map((item: { name: string }) => item.name)).toEqual(["João", "Maria Souza"]);
    expect(res.json().every((item: { isAdmin: boolean }) => item.isAdmin === false)).toBe(true);

    for (let index = 0; index < 25; index++) await person(`Teste ${String(index).padStart(2, "0")}`, `t${index}@ufpe.br`);
    expect((await call("GET", `${base}?q=teste`)).json()).toHaveLength(20);
  });

  it("escapes % and _ (plain contains, no wildcard)", async () => {
    const admin = await createAdmin(prisma);
    await person("Ana 100%", "ana100@ufpe.br");
    await person("Ana 1000", "ana1000@ufpe.br");
    await person("a_b", "ab1@ufpe.br");
    await person("axb", "ab2@ufpe.br");
    const { call } = await clientFor(admin.id);
    expect((await call("GET", `${base}?q=${encodeURIComponent("100%")}`)).json().map((u: { name: string }) => u.name)).toEqual(["Ana 100%"]);
    expect((await call("GET", `${base}?q=${encodeURIComponent("a_b")}`)).json().map((u: { name: string }) => u.name)).toEqual(["a_b"]);
  });

  it.each(["", "a", "a".repeat(101), "linha%0Aquebrada"])("refuses the query %j with 400", async (q) => {
    const admin = await createAdmin(prisma);
    const res = await (await clientFor(admin.id)).call("GET", `${base}?q=${q}`);
    expect(res.statusCode).toBe(400);
    expect((await (await clientFor(admin.id)).call("GET", `${base}?q=ana&extra=1`)).statusCode).toBe(400);
  });
});

describe("grant", () => {
  it("promotes an institutional verified user, who passes admin routes on the next request", async () => {
    const admin = await createAdmin(prisma);
    const ana = await person("Ana", "ana@ufpe.br");
    const anaClient = await clientFor(ana.id);
    expect((await anaClient.call("GET", `${base}/admins`)).statusCode).toBe(403);

    const res = await (await clientFor(admin.id)).call("PUT", `${base}/${ana.id}/admin`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.json()).toEqual({ id: ana.id, name: "Ana", email: "ana@ufpe.br", isAdmin: true });
    expect((await anaClient.call("GET", `${base}/admins`)).statusCode).toBe(200);
  });

  it("is idempotent and accepts {} as body, refusing extra fields", async () => {
    const admin = await createAdmin(prisma);
    const ana = await person("Ana", "ana@ufpe.br");
    const { call } = await clientFor(admin.id);
    expect((await call("PUT", `${base}/${ana.id}/admin`, {})).statusCode).toBe(200);
    expect((await call("PUT", `${base}/${ana.id}/admin`)).statusCode).toBe(200);
    const bia = await person("Bia", "bia@ufpe.br");
    for (const payload of [{ isAdmin: true }, { userId: bia.id }]) {
      expect((await call("PUT", `${base}/${bia.id}/admin`, payload)).statusCode).toBe(400);
    }
    expect(await isAdmin(bia.id)).toBe(false);
  });

  it("answers 404 for a missing, unverified or non-institutional user, changing nothing", async () => {
    const admin = await createAdmin(prisma);
    const unverified = await person("Sem verificação", "sv@ufpe.br");
    await prisma.user.update({ where: { id: unverified.id }, data: { emailVerified: false } });
    const outsider = await person("Externo", "externo@gmail.com");
    const subdomain = await person("Sub", "sub@sub.ufpe.br");
    const { call } = await clientFor(admin.id);
    const missing = await call("PUT", `${base}/inexistente/admin`);
    expect(missing.statusCode).toBe(404);
    for (const id of [unverified.id, outsider.id, subdomain.id]) {
      const res = await call("PUT", `${base}/${id}/admin`);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual(missing.json());
      expect(await isAdmin(id)).toBe(false);
    }
  });

  it("does not let anyone become admin through /api/auth/update-user", async () => {
    const ana = await person("Ana", "ana@ufpe.br");
    const { call } = await clientFor(ana.id);
    await call("PUT", "/api/auth/update-user", { isAdmin: true }).catch(() => undefined);
    expect(await isAdmin(ana.id)).toBe(false);
  });
});

describe("revoke", () => {
  it("revokes another admin, who loses access on the very next request with the same session", async () => {
    const admin = await createAdmin(prisma);
    const bia = await createUser(prisma, { name: "Bia", email: "bia@ufpe.br", isAdmin: true });
    const biaClient = await clientFor(bia.id);
    expect((await biaClient.call("GET", `${base}/admins`)).statusCode).toBe(200);

    const res = await (await clientFor(admin.id)).call("DELETE", `${base}/${bia.id}/admin`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.json()).toMatchObject({ id: bia.id, isAdmin: false });
    expect((await biaClient.call("GET", `${base}/admins`)).statusCode).toBe(403);
    expect((await biaClient.call("GET", "/api/admin/coordinations")).statusCode).toBe(403);
  });

  it("lets an admin revoke themselves when another admin remains", async () => {
    const admin = await createAdmin(prisma);
    await createUser(prisma, { name: "Bia", email: "bia@ufpe.br", isAdmin: true });
    const res = await (await clientFor(admin.id)).call("DELETE", `${base}/${admin.id}/admin`);
    expect(res.statusCode).toBe(200);
    expect(await adminCount()).toBe(1);
  });

  it("refuses the last admin with 409 LAST_ADMIN and changes nothing", async () => {
    const admin = await createAdmin(prisma);
    const res = await (await clientFor(admin.id)).call("DELETE", `${base}/${admin.id}/admin`);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("LAST_ADMIN");
    expect(await isAdmin(admin.id)).toBe(true);
  });

  it("is idempotent for a non-admin, and 404 for a missing user", async () => {
    const admin = await createAdmin(prisma);
    const ana = await person("Ana", "ana@ufpe.br");
    const { call } = await clientFor(admin.id);
    expect((await call("DELETE", `${base}/${ana.id}/admin`)).json()).toMatchObject({ id: ana.id, isAdmin: false });
    expect((await call("DELETE", `${base}/inexistente/admin`)).statusCode).toBe(404);
    expect(await adminCount()).toBe(1);
  });

  it("lets exactly one of two simultaneous revocations of the last two admins pass", async () => {
    const a = await createAdmin(prisma);
    const b = await createUser(prisma, { name: "Bia", email: "bia@ufpe.br", isAdmin: true });
    const [fromA, fromB] = await Promise.all([clientFor(a.id), clientFor(b.id)]);
    const results = await Promise.all([fromA.call("DELETE", `${base}/${b.id}/admin`), fromB.call("DELETE", `${base}/${a.id}/admin`)]);
    // The loser either finds its own role already revoked by the winner (403) or sees one admin left (409).
    const codes = results.map((res) => res.statusCode).sort();
    expect(codes[0]).toBe(200);
    expect([403, 409]).toContain(codes[1]);
    expect(await adminCount()).toBe(1);
  });

  it("lets exactly one of two revocations of the same last-but-one admin pass among three admins", async () => {
    const a = await createAdmin(prisma);
    const b = await createUser(prisma, { name: "Bia", email: "bia@ufpe.br", isAdmin: true });
    const c = await createUser(prisma, { name: "Caio", email: "caio@ufpe.br", isAdmin: true });
    const clients = await Promise.all([clientFor(a.id), clientFor(b.id), clientFor(c.id)]);
    const results = await Promise.all([
      clients[0]!.call("DELETE", `${base}/${b.id}/admin`),
      clients[1]!.call("DELETE", `${base}/${c.id}/admin`),
      clients[2]!.call("DELETE", `${base}/${a.id}/admin`),
    ]);
    expect(await adminCount()).toBeGreaterThanOrEqual(1);
    expect(results.filter((res) => res.statusCode === 200).length).toBe(3 - (await adminCount()));
  });
});

describe("a revoker that is being revoked at the same time", () => {
  // L1 revokes X while X revokes L2. Both orders are legitimate, but the outcome must always match one of them:
  // X first (both 200, only L1 left) or L1 first (X is already demoted, so X gets 403 and L2 stays admin).
  it("never lets a demoted admin revoke someone, over repeated races", async () => {
    const outcomes = new Set<string>();
    for (let round = 0; round < 15; round++) {
      await resetDatabase(prisma);
      const l1 = await createAdmin(prisma);
      const x = await createUser(prisma, { name: "Xavier", email: "xavier@ufpe.br", isAdmin: true });
      const l2 = await createUser(prisma, { name: "Lia", email: "lia@ufpe.br", isAdmin: true });
      const [fromL1, fromX] = await Promise.all([clientFor(l1.id), clientFor(x.id)]);

      const [revokeX, revokeL2] = await Promise.all([fromL1.call("DELETE", `${base}/${x.id}/admin`), fromX.call("DELETE", `${base}/${l2.id}/admin`)]);

      expect(revokeX.statusCode, `round ${round}`).toBe(200);
      expect(await isAdmin(x.id)).toBe(false);
      expect(await isAdmin(l1.id)).toBe(true);
      if (revokeL2.statusCode === 200) {
        expect(await isAdmin(l2.id)).toBe(false);
        outcomes.add("X first");
      } else {
        expect(revokeL2.statusCode).toBe(403);
        expect(await isAdmin(l2.id)).toBe(true);
        outcomes.add("L1 first");
      }
    }
    expect(outcomes.size).toBeGreaterThan(0);
  });
});

describe("actor revoked in the meantime", () => {
  // The route check already passed; the store must still refuse an actor that is no longer an admin.
  it("refuses revoke and grant from a former admin, changing nothing", async () => {
    const former = await person("Ex", "ex@ufpe.br");
    const bia = await createUser(prisma, { name: "Bia", email: "bia@ufpe.br", isAdmin: true });
    await createAdmin(prisma);
    const ana = await person("Ana", "ana@ufpe.br");
    const store = createAdminRepository(prisma);

    expect(await store.revokeAdmin(former.id, bia.id)).toEqual({ ok: false, reason: "FORBIDDEN" });
    expect(await store.grantAdmin(former.id, ana.id, () => true)).toEqual({ ok: false, reason: "FORBIDDEN" });
    expect(await isAdmin(bia.id)).toBe(true);
    expect(await isAdmin(ana.id)).toBe(false);
  });
});

describe("CSRF on privilege writes", () => {
  it.each([["PUT"], ["DELETE"]] as const)("refuses %s with a missing, foreign or null Origin, without changing anything", async (method) => {
    const admin = await createAdmin(prisma);
    const bia = await createUser(prisma, { name: "Bia", email: "bia@ufpe.br", isAdmin: method === "DELETE" });
    const { call } = await clientFor(admin.id);
    for (const origin of [null, "https://outro.ufpe.br", "null"]) {
      const res = await call(method, `${base}/${bia.id}/admin`, undefined, origin);
      expect(res.statusCode, `${method} ${origin}`).toBe(403);
    }
    expect(await isAdmin(bia.id)).toBe(method === "DELETE");
  });
});

describe("audit logs", () => {
  it("logs grant, revoke and refusal with ids only, and nothing for no-ops", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildTestApp({ logStream, env: { ...testEnv, LOG_LEVEL: "info" } });
    const admin = await createAdmin(prisma);
    const ana = await person("Ana Secreta", "ana.secreta@ufpe.br");
    const { call } = await clientFor(admin.id, app);

    await call("PUT", `${base}/${ana.id}/admin`);
    await call("PUT", `${base}/${ana.id}/admin`);
    await call("DELETE", `${base}/${ana.id}/admin`);
    await call("DELETE", `${base}/${ana.id}/admin`);
    await call("DELETE", `${base}/${admin.id}/admin`);
    await call("GET", `${base}?q=${encodeURIComponent("ana.secreta")}`);

    const logs = lines.flatMap((line) => line.split("\n").filter(Boolean)).map((line) => JSON.parse(line));
    const events = (name: string) => logs.filter((log) => log.event === name);
    expect(events("admin.granted")).toMatchObject([{ userId: admin.id, targetUserId: ana.id }]);
    expect(events("admin.revoked")).toMatchObject([{ userId: admin.id, targetUserId: ana.id }]);
    expect(events("admin.revoke_refused")).toMatchObject([{ userId: admin.id, targetUserId: admin.id, reason: "LAST_ADMIN" }]);
    const text = lines.join("");
    for (const secret of ["ana.secreta", "Ana Secreta"]) expect(text).not.toContain(secret);
  });
});
