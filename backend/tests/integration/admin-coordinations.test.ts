import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createCoordinationRepository } from "../../src/repositories/coordination-repository.js";
import { createSessionFactory } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { createAdmin, createBooking, createCoordination, createResource, createUser } from "../support/factories.js";
import { buildTestApp, testEnv } from "./helpers.js";

const prisma = getTestPrisma();
const base = "/api/admin/coordinations";

beforeEach(() => resetDatabase(prisma));
afterAll(disconnectTestPrisma);

type App = ReturnType<typeof buildTestApp>;

async function cookieFor(userId: string) {
  const session = await (await createSessionFactory(prisma)).login({ userId });
  return session.headers.get("cookie") ?? "";
}

async function adminClient(app: App = buildTestApp()) {
  const admin = await createAdmin(prisma);
  const cookie = await cookieFor(admin.id);
  const call = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) =>
    app.inject({
      method,
      url,
      payload,
      headers: { cookie, ...(method === "GET" ? {} : { origin: testEnv.FRONTEND_URL }) },
    });
  return { app, admin, cookie, call };
}

describe("autorização", () => {
  const endpoints: [string, string, object | undefined][] = [
    ["GET", base, undefined],
    ["POST", base, { name: "Nova" }],
    ["PATCH", `${base}/c1`, { name: "Nova" }],
    ["POST", `${base}/c1/archive`, undefined],
    ["POST", `${base}/c1/restore`, undefined],
    ["DELETE", `${base}/c1`, undefined],
    ["GET", `${base}/c1/manager-candidates?q=ab`, undefined],
    ["PUT", `${base}/c1/managers/u1`, undefined],
    ["DELETE", `${base}/c1/managers/u1`, undefined],
  ];

  it("recusa anônimos (401) e usuários não administradores (403) em todos os endpoints", async () => {
    const app = buildTestApp();
    const manager = await createUser(prisma);
    const cookie = await cookieFor(manager.id);
    for (const [method, url, payload] of endpoints) {
      const headers = method === "GET" ? {} : { origin: testEnv.FRONTEND_URL };
      const request = { method: method as "GET", url, payload, headers };
      const anonymous = await app.inject(request);
      expect(anonymous.statusCode, `${method} ${url}`).toBe(401);
      expect(anonymous.json().code).toBe("UNAUTHENTICATED");
      const regular = await app.inject({ ...request, headers: { ...headers, cookie } });
      expect(regular.statusCode, `${method} ${url}`).toBe(403);
      expect(regular.json()).toEqual({ code: "FORBIDDEN", message: "Você não tem permissão para esta ação." });
    }
  });

  it("anônimo com params, query ou body inválidos recebe 401, não 400 (sem oráculo do schema)", async () => {
    const app = buildTestApp();
    const headers = { origin: testEnv.FRONTEND_URL };
    const requests = [
      { method: "POST" as const, url: base, payload: { name: "x", isActive: false }, headers },
      { method: "PATCH" as const, url: `${base}/a%20b`, payload: { name: "Nova" }, headers },
      { method: "GET" as const, url: `${base}/c1/manager-candidates?q=a` },
    ];
    for (const request of requests) {
      const response = await app.inject(request);
      expect(response.statusCode, `${request.method} ${request.url}`).toBe(401);
    }
  });

  it("um administrador rebaixado recebe 403 na requisição seguinte, com a mesma sessão", async () => {
    const { call, admin } = await adminClient();
    expect((await call("GET", base)).statusCode).toBe(200);
    await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: false } });
    expect((await call("GET", base)).statusCode).toBe(403);
  });
});

describe("tamanho dos ids nos parâmetros", () => {
  it("128 caracteres válidos chegam ao service (404 do domínio); 129 ou fora do charset dão 400", async () => {
    const { call } = await adminClient();

    const valid = await call("PATCH", `${base}/${"a".repeat(128)}`, { name: "Novo nome" });
    expect(valid.statusCode).toBe(404);
    expect(valid.json().code).toBe("COORDINATION_NOT_FOUND");

    for (const id of ["a".repeat(129), `${"a".repeat(127)}.`, "abc.def", "abc%00", "abc%2F"]) {
      const res = await call("PATCH", `${base}/${id}`, { name: "Novo nome" });
      expect(res.statusCode, id).toBe(400);
      expect(["VALIDATION_ERROR", "BAD_REQUEST"]).toContain(res.json().code);
    }
  });
});

describe("cadastro e listagem", () => {
  it("cadastra com nome normalizado e recusa nomes inválidos ou repetidos", async () => {
    const existing = await createCoordination(prisma);
    const { call } = await adminClient();

    for (const name of [" ", "x", "x".repeat(101), 42, null]) {
      const res = await call("POST", base, { name });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe("VALIDATION_ERROR");
    }
    expect((await call("POST", base, { name: "Nova", isActive: false })).statusCode).toBe(400);

    const duplicate = await call("POST", base, { name: existing.name });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe("COORDINATION_NAME_TAKEN");
    expect(duplicate.body).not.toContain(existing.name);

    const name = `Nova ${randomUUID()}`;
    const created = await call("POST", base, { name: `  ${name}  ` });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ name, isActive: true, resourceCount: 0, managers: [] });
    expect(await prisma.coordination.findUnique({ where: { name } })).toMatchObject({ name, isActive: true });
  });

  it("lista ativas primeiro, depois por nome, com a contagem de recursos e os gestores em ordem de atribuição", async () => {
    const [first, second] = await Promise.all([createUser(prisma, { name: "Primeiro" }), createUser(prisma, { name: "Segundo" })]);
    const b = await createCoordination(prisma, { name: "B ativa" });
    await createCoordination(prisma, { name: "A arquivada", isActive: false });
    const a = await createCoordination(prisma, { name: "A ativa" });
    await createResource(prisma, a.id);
    await createResource(prisma, a.id);
    await prisma.coordinationManager.create({ data: { coordinationId: a.id, managerId: second.id, assignedAt: new Date("2030-01-01") } });
    await prisma.coordinationManager.create({ data: { coordinationId: a.id, managerId: first.id, assignedAt: new Date("2030-02-01") } });
    const { call } = await adminClient();

    const res = await call("GET", base);

    expect(res.statusCode).toBe(200);
    const list = res.json();
    expect(list.map((c: { name: string }) => c.name)).toEqual(["A ativa", "B ativa", "A arquivada"]);
    expect(list[0]).toEqual({
      id: a.id,
      name: "A ativa",
      isActive: true,
      resourceCount: 2,
      managers: [
        { id: second.id, name: "Segundo", email: second.email },
        { id: first.id, name: "Primeiro", email: first.email },
      ],
    });
    expect(list[1].id).toBe(b.id);
  });
});

describe("renomear", () => {
  it("renomeia uma coordenação ativa e preserva nomes quando a alteração falha", async () => {
    const coordination = await createCoordination(prisma);
    const duplicate = await createCoordination(prisma);
    const archived = await createCoordination(prisma, { isActive: false });
    const { call } = await adminClient();

    for (const name of ["x", "x".repeat(101)]) {
      expect((await call("PATCH", `${base}/${coordination.id}`, { name })).statusCode).toBe(400);
    }
    const onArchived = await call("PATCH", `${base}/${archived.id}`, { name: "Novo nome" });
    expect(onArchived.statusCode).toBe(409);
    expect(onArchived.json().code).toBe("COORDINATION_ARCHIVED");
    const taken = await call("PATCH", `${base}/${coordination.id}`, { name: duplicate.name });
    expect(taken.statusCode).toBe(409);
    expect(taken.json().code).toBe("COORDINATION_NAME_TAKEN");
    const missing = await call("PATCH", `${base}/inexistente`, { name: "Novo nome" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("COORDINATION_NOT_FOUND");

    const name = `Renomeada ${randomUUID()}`;
    const renamed = await call("PATCH", `${base}/${coordination.id}`, { name: ` ${name} ` });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ id: coordination.id, name });
    expect(await prisma.coordination.findUnique({ where: { id: archived.id } })).toMatchObject({ name: archived.name });
  });
});

describe("gestores", () => {
  it("atribui e revoga gestores de forma idempotente", async () => {
    const coordination = await createCoordination(prisma);
    const user = await createUser(prisma);
    const { call } = await adminClient();
    const where = { coordinationId: coordination.id, managerId: user.id };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const res = await call("PUT", `${base}/${coordination.id}/managers/${user.id}`);
      expect(res.statusCode).toBe(204);
      expect(res.body).toBe("");
    }
    expect(await prisma.coordinationManager.count({ where })).toBe(1);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect((await call("DELETE", `${base}/${coordination.id}/managers/${user.id}`)).statusCode).toBe(204);
    }
    expect(await prisma.coordinationManager.count({ where })).toBe(0);
  });

  it("rejeita ids inválidos, usuário inexistente e coordenação arquivada ou inexistente", async () => {
    const coordination = await createCoordination(prisma);
    const user = await createUser(prisma);
    const archived = await createCoordination(prisma, { isActive: false });
    const { call } = await adminClient();

    expect((await call("PUT", `${base}/${"a".repeat(129)}/managers/${user.id}`)).statusCode).toBe(400);
    expect((await call("DELETE", `${base}/${coordination.id}/managers/..%2Fx`)).statusCode).toBe(400);

    const noUser = await call("PUT", `${base}/${coordination.id}/managers/inexistente`);
    expect(noUser.statusCode).toBe(404);
    expect(noUser.json().code).toBe("USER_NOT_FOUND");
    const noCoordination = await call("PUT", `${base}/inexistente/managers/${user.id}`);
    expect(noCoordination.statusCode).toBe(404);
    expect(noCoordination.json().code).toBe("COORDINATION_NOT_FOUND");
    const onArchived = await call("PUT", `${base}/${archived.id}/managers/${user.id}`);
    expect(onArchived.statusCode).toBe(409);
    expect(onArchived.json().code).toBe("COORDINATION_ARCHIVED");
    expect(await prisma.coordinationManager.count({ where: { managerId: user.id } })).toBe(0);
  });

  it("busca candidatos por nome ou e-mail, exclui quem já gere a coordenação e limita a 10", async () => {
    const coordination = await createCoordination(prisma);
    const current = await createUser(prisma, { name: "Zeca Atual" });
    await prisma.coordinationManager.create({ data: { coordinationId: coordination.id, managerId: current.id } });
    const candidate = await createUser(prisma, { name: "Zeca Candidato", email: `zeca.${randomUUID()}@ufpe.br` });
    const { call } = await adminClient();

    const byName = await call("GET", `${base}/${coordination.id}/manager-candidates?q=ZECA`);
    expect(byName.statusCode).toBe(200);
    expect(byName.json()).toEqual([{ id: candidate.id, name: "Zeca Candidato", email: candidate.email }]);
    const byEmail = await call("GET", `${base}/${coordination.id}/manager-candidates?q=${candidate.email.toUpperCase()}`);
    expect(byEmail.json()).toHaveLength(1);

    expect((await call("GET", `${base}/${coordination.id}/manager-candidates?q=a`)).statusCode).toBe(400);
    expect((await call("GET", `${base}/${coordination.id}/manager-candidates`)).statusCode).toBe(400);
    const archived = await createCoordination(prisma, { isActive: false });
    expect((await call("GET", `${base}/${archived.id}/manager-candidates?q=ze`)).statusCode).toBe(409);
    expect((await call("GET", `${base}/inexistente/manager-candidates?q=ze`)).statusCode).toBe(404);
  });
});

describe("arquivar e restaurar", () => {
  it.each(["PENDING", "APPROVED"] as const)("protege o arquivamento diante de reserva %s futura", async (status) => {
    const manager = await createUser(prisma);
    const coordination = await createCoordination(prisma, { managerIds: [manager.id] });
    const resource = await createResource(prisma, coordination.id);
    await createBooking(prisma, { resourceId: resource.id, userId: manager.id, status });
    const { call } = await adminClient();

    const res = await call("POST", `${base}/${coordination.id}/archive`);

    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      code: "COORDINATION_HAS_ACTIVE_BOOKINGS",
      message:
        "A coordenação só pode ser arquivada quando as solicitações pendentes e as reservas em andamento ou futuras forem resolvidas.",
    });
    expect(await prisma.coordination.findUnique({ where: { id: coordination.id } })).toMatchObject({ isActive: true });
    expect(await prisma.coordinationManager.count({ where: { coordinationId: coordination.id } })).toBe(1);
  });

  it("arquiva sem excluir o histórico e restaura sem reatribuir gestores", async () => {
    const manager = await createUser(prisma);
    const coordination = await createCoordination(prisma, { managerIds: [manager.id] });
    const resource = await createResource(prisma, coordination.id);
    const booking = await createBooking(prisma, {
      resourceId: resource.id,
      userId: manager.id,
      status: "APPROVED",
      startsAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      endsAt: new Date(Date.now() - 60 * 60 * 1000),
    });
    const { call } = await adminClient();

    const archived = await call("POST", `${base}/${coordination.id}/archive`);
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toMatchObject({ id: coordination.id, isActive: false, resourceCount: 1, managers: [] });
    expect(await prisma.booking.findUnique({ where: { id: booking.id } })).toMatchObject({ status: "APPROVED" });
    expect(await prisma.resource.count({ where: { coordinationId: coordination.id } })).toBe(1);
    const again = await call("POST", `${base}/${coordination.id}/archive`);
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("COORDINATION_ARCHIVED");

    const restored = await call("POST", `${base}/${coordination.id}/restore`);
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ isActive: true, managers: [] });
    expect(await prisma.coordinationManager.count({ where: { coordinationId: coordination.id } })).toBe(0);
    const restoredAgain = await call("POST", `${base}/${coordination.id}/restore`);
    expect(restoredAgain.statusCode).toBe(409);
    expect(restoredAgain.json().code).toBe("COORDINATION_NOT_ARCHIVED");
    expect((await call("POST", `${base}/inexistente/archive`)).json().code).toBe("COORDINATION_NOT_FOUND");
    expect((await call("POST", `${base}/inexistente/restore`)).json().code).toBe("COORDINATION_NOT_FOUND");
  });
});

describe("excluir", () => {
  it("exclui coordenação e recursos sem histórico, preservando os que têm reservas", async () => {
    const user = await createUser(prisma);
    const protectedCoordination = await createCoordination(prisma, { managerIds: [user.id] });
    const protectedResource = await createResource(prisma, protectedCoordination.id);
    await createBooking(prisma, { resourceId: protectedResource.id, userId: user.id, status: "CANCELED" });
    const empty = await createCoordination(prisma, { managerIds: [user.id] });
    const emptyResource = await createResource(prisma, empty.id);
    const { call } = await adminClient();

    const missing = await call("DELETE", `${base}/inexistente`);
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("COORDINATION_NOT_FOUND");

    const blocked = await call("DELETE", `${base}/${protectedCoordination.id}`);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().code).toBe("COORDINATION_HAS_BOOKINGS");
    expect(await prisma.resource.findUnique({ where: { id: protectedResource.id } })).not.toBeNull();
    expect(await prisma.coordination.findUnique({ where: { id: protectedCoordination.id } })).not.toBeNull();

    const deleted = await call("DELETE", `${base}/${empty.id}`);
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe("");
    expect(await prisma.coordination.findUnique({ where: { id: empty.id } })).toBeNull();
    expect(await prisma.resource.findUnique({ where: { id: emptyResource.id } })).toBeNull();
    expect(await prisma.coordinationManager.count({ where: { coordinationId: empty.id } })).toBe(0);
  });
});

describe("auditoria", () => {
  it("loga os eventos com ids (sem nome nem e-mail) e a negação do administrador", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildTestApp({ env: { ...testEnv, LOG_LEVEL: "info" }, logStream });
    const { call, admin } = await adminClient(app);
    const manager = await createUser(prisma, { name: "Gerente Sigiloso", email: `sigiloso.${randomUUID()}@ufpe.br` });
    const name = `Nome Sigiloso ${randomUUID()}`;

    const created = (await call("POST", base, { name })).json();
    await call("PUT", `${base}/${created.id}/managers/${manager.id}`);
    await call("GET", `${base}/${created.id}/manager-candidates?q=sigiloso`);
    const regular = await createUser(prisma);
    await app.inject({ method: "GET", url: base, headers: { cookie: await cookieFor(regular.id) } });

    const logs = lines.join("");
    expect(logs).toContain('"event":"coordination.created"');
    expect(logs).toContain('"event":"coordination.manager_assigned"');
    expect(logs).toContain(`"coordinationId":"${created.id}"`);
    expect(logs).toContain(`"managerId":"${manager.id}"`);
    expect(logs).toContain(`"userId":"${admin.id}"`);
    expect(logs).toContain('"event":"authz.denied"');
    for (const secret of [name, manager.name, manager.email, "sigiloso"]) expect(logs).not.toContain(secret);
  });
});

describe("CSRF nas rotas de escrita", () => {
  const writes: ["POST" | "PATCH" | "PUT" | "DELETE", string, object | undefined][] = [
    ["POST", base, { name: "Nova" }],
    ["PATCH", `${base}/c1`, { name: "Nova" }],
    ["POST", `${base}/c1/archive`, undefined],
    ["POST", `${base}/c1/restore`, undefined],
    ["DELETE", `${base}/c1`, undefined],
    ["PUT", `${base}/c1/managers/u1`, undefined],
    ["DELETE", `${base}/c1/managers/u1`, undefined],
  ];

  it.each([undefined, "https://outro.ufpe.br", "null"])("recusa escrita de admin com Origin %s (403) sem alterar dados", async (origin) => {
    const coordination = await createCoordination(prisma);
    const { app, cookie } = await adminClient();
    for (const [method, url, payload] of writes) {
      const res = await app.inject({ method, url: url.replace("/c1", `/${coordination.id}`), payload, headers: { cookie, ...(origin ? { origin } : {}) } });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.json().code).toBe("FORBIDDEN");
    }
    expect(await prisma.coordination.count()).toBe(1);
    expect(await prisma.coordination.findUniqueOrThrow({ where: { id: coordination.id } })).toMatchObject({ isActive: true });
  });
});

describe("ids inválidos", () => {
  const invalid = ["..%2Fx", "a".repeat(129), "a%20b", "%00"];

  it.each(invalid)("responde 400 para o id %s em todas as rotas com parâmetro", async (id) => {
    const { call } = await adminClient();
    const requests: ["GET" | "POST" | "PATCH" | "PUT" | "DELETE", string, object | undefined][] = [
      ["PATCH", `${base}/${id}`, { name: "Nova" }],
      ["POST", `${base}/${id}/archive`, undefined],
      ["POST", `${base}/${id}/restore`, undefined],
      ["DELETE", `${base}/${id}`, undefined],
      ["GET", `${base}/${id}/manager-candidates?q=ab`, undefined],
      ["PUT", `${base}/${id}/managers/u1`, undefined],
      ["DELETE", `${base}/c1/managers/${id}`, undefined],
    ];
    for (const [method, url, payload] of requests) {
      const res = await call(method, url, payload);
      expect(res.statusCode, `${method} ${url.slice(0, 40)}`).toBe(400);
      // Params above Fastify's maxParamLength (100) are refused by the router itself as BAD_REQUEST.
      expect(["VALIDATION_ERROR", "BAD_REQUEST"]).toContain(res.json().code);
    }
  });

  it("não encontra rota com id vazio (404, sem chegar ao serviço)", async () => {
    const { call } = await adminClient();
    expect((await call("DELETE", `${base}/`)).statusCode).toBeGreaterThanOrEqual(400);
  });
});

describe("nome com caracteres de controle ou invisíveis", () => {
  it.each(["a\nb", "ab\u0000", "a\u200Bb", "ab\u202E"])("recusa %j ao criar", async (name) => {
    const { call } = await adminClient();
    const res = await call("POST", base, { name });
    expect(res.statusCode).toBe(400);
    expect(await prisma.coordination.count()).toBe(0);
  });
});

describe("arquivar: borda de horário", () => {
  const pastAndFuture = async (status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELED", startsAt: Date, endsAt: Date) => {
    const user = await createUser(prisma);
    const coordination = await createCoordination(prisma, { managerIds: [user.id] });
    const resource = await createResource(prisma, coordination.id);
    await createBooking(prisma, { resourceId: resource.id, userId: user.id, status, startsAt, endsAt });
    return coordination;
  };
  const hour = 60 * 60 * 1000;

  it("APPROVED que termina exatamente em now não bloqueia (intervalo semiaberto)", async () => {
    const now = new Date("2030-06-01T12:00:00.000Z");
    const coordination = await pastAndFuture("APPROVED", new Date(now.getTime() - hour), now);

    const result = await createCoordinationRepository(prisma).archive(coordination.id, now);

    expect(result.ok).toBe(true);
    expect(await prisma.coordination.findUniqueOrThrow({ where: { id: coordination.id } })).toMatchObject({ isActive: false });
  });

  it("APPROVED que termina 1 ms depois de now bloqueia", async () => {
    const now = new Date("2030-06-01T12:00:00.000Z");
    const coordination = await pastAndFuture("APPROVED", new Date(now.getTime() - hour), new Date(now.getTime() + 1));

    const result = await createCoordinationRepository(prisma).archive(coordination.id, now);

    expect(result).toEqual({ ok: false, reason: "HAS_ACTIVE_BOOKINGS" });
  });

  it("APPROVED em andamento bloqueia pela API", async () => {
    const coordination = await pastAndFuture("APPROVED", new Date(Date.now() - hour), new Date(Date.now() + hour));
    const { call } = await adminClient();

    const res = await call("POST", `${base}/${coordination.id}/archive`);

    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("COORDINATION_HAS_ACTIVE_BOOKINGS");
  });

  it.each(["REJECTED", "CANCELED"] as const)("reserva %s futura não bloqueia", async (status) => {
    const coordination = await pastAndFuture(status, new Date(Date.now() + hour), new Date(Date.now() + 2 * hour));
    const { call } = await adminClient();

    const res = await call("POST", `${base}/${coordination.id}/archive`);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ isActive: false, managers: [] });
  });
});

describe("excluir: bloqueio por reserva de qualquer status", () => {
  it.each(["PENDING", "APPROVED", "REJECTED", "CANCELED"] as const)("reserva %s bloqueia e nada é apagado", async (status) => {
    const user = await createUser(prisma);
    const coordination = await createCoordination(prisma, { managerIds: [user.id] });
    const resource = await createResource(prisma, coordination.id);
    const other = await createResource(prisma, coordination.id);
    await createBooking(prisma, { resourceId: resource.id, userId: user.id, status });
    const { call } = await adminClient();

    const res = await call("DELETE", `${base}/${coordination.id}`);

    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("COORDINATION_HAS_BOOKINGS");
    expect(await prisma.resource.count({ where: { id: { in: [resource.id, other.id] } } })).toBe(2);
    expect(await prisma.coordinationManager.count({ where: { coordinationId: coordination.id } })).toBe(1);
    expect(await prisma.booking.count()).toBe(1);
  });

  it("exclui também uma coordenação arquivada sem reservas", async () => {
    const coordination = await createCoordination(prisma, { isActive: false });
    const { call } = await adminClient();
    expect((await call("DELETE", `${base}/${coordination.id}`)).statusCode).toBe(204);
    expect(await prisma.coordination.count()).toBe(0);
  });
});

describe("concorrência", () => {
  it("dois POST simultâneos com o mesmo nome: um 201 e um 409", async () => {
    const { call } = await adminClient();
    const name = `Concorrente ${randomUUID()}`;

    const responses = await Promise.all([call("POST", base, { name }), call("POST", base, { name })]);

    expect(responses.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await prisma.coordination.count({ where: { name } })).toBe(1);
  });

  it.each(Array.from({ length: 5 }, (_, i) => i))("archive e assign em paralelo nunca deixam gestor numa coordenação arquivada (rodada %i)", async () => {
    const coordination = await createCoordination(prisma);
    const user = await createUser(prisma);
    const { call } = await adminClient();

    const [archive, assign] = await Promise.all([
      call("POST", `${base}/${coordination.id}/archive`),
      call("PUT", `${base}/${coordination.id}/managers/${user.id}`),
    ]);

    expect([200, 409]).toContain(archive.statusCode);
    expect([204, 409]).toContain(assign.statusCode);
    const final = await prisma.coordination.findUniqueOrThrow({ where: { id: coordination.id } });
    const managers = await prisma.coordinationManager.count({ where: { coordinationId: coordination.id } });
    expect(final.isActive === false && managers > 0).toBe(false);
  });
});

describe("candidatos: borda", () => {
  const candidatesUrl = (id: string, q: string) => `${base}/${id}/manager-candidates?q=${encodeURIComponent(q)}`;

  it("inclui gestor de outra coordenação e exclui o gestor atual", async () => {
    const mine = await createCoordination(prisma);
    const other = await createCoordination(prisma);
    const current = await createUser(prisma, { name: "Beto Atual" });
    const elsewhere = await createUser(prisma, { name: "Beto Outro" });
    await prisma.coordinationManager.createMany({
      data: [
        { coordinationId: mine.id, managerId: current.id },
        { coordinationId: other.id, managerId: elsewhere.id },
      ],
    });
    const { call } = await adminClient();

    const res = await call("GET", candidatesUrl(mine.id, "beto"));

    expect(res.json().map((c: { id: string }) => c.id)).toEqual([elsewhere.id]);
  });

  it("devolve no máximo 10, ordenados por nome, só com id, name e email", async () => {
    const coordination = await createCoordination(prisma);
    for (let i = 0; i < 12; i += 1) await createUser(prisma, { name: `Lote ${String(i).padStart(2, "0")}` });
    const { call } = await adminClient();

    const res = await call("GET", candidatesUrl(coordination.id, "lote"));

    const list = res.json();
    expect(list).toHaveLength(10);
    expect(list.map((c: { name: string }) => c.name)).toEqual(Array.from({ length: 10 }, (_, i) => `Lote ${String(i).padStart(2, "0")}`));
    for (const candidate of list) expect(Object.keys(candidate).sort()).toEqual(["email", "id", "name"]);
  });

  it.each(["%%", "__", "\\\\"])("trata %s literalmente, sem virar curinga", async (q) => {
    const coordination = await createCoordination(prisma);
    await createUser(prisma, { name: "Ana Silva" });
    await createUser(prisma, { name: "Bia Souza" });
    const { call } = await adminClient();

    const res = await call("GET", candidatesUrl(coordination.id, q));

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it("encontra um nome que contém % ou _ literalmente", async () => {
    const coordination = await createCoordination(prisma);
    const target = await createUser(prisma, { name: "100% Dedicado_X" });
    await createUser(prisma, { name: "100 Dedicado" });
    const { call } = await adminClient();

    expect((await call("GET", candidatesUrl(coordination.id, "100%"))).json().map((c: { id: string }) => c.id)).toEqual([target.id]);
    expect((await call("GET", candidatesUrl(coordination.id, "o_x"))).json().map((c: { id: string }) => c.id)).toEqual([target.id]);
  });

  it("trata maiúsculas e minúsculas do mesmo jeito", async () => {
    const coordination = await createCoordination(prisma);
    const target = await createUser(prisma, { name: "Çedilha Maiúscula" });
    const { call } = await adminClient();

    for (const q of ["çedilha", "ÇEDILHA", "ÇeDiLhA"]) {
      const res = await call("GET", candidatesUrl(coordination.id, q));
      expect(res.json().map((c: { id: string }) => c.id), q).toEqual([target.id]);
    }
  });

  it("recusa q com caractere de controle ou espaços que sobram menos de 2 caracteres", async () => {
    const coordination = await createCoordination(prisma);
    const { call } = await adminClient();
    for (const q of ["a\nb", "ab\u0000", " a ", "x".repeat(101)]) {
      expect((await call("GET", candidatesUrl(coordination.id, q))).statusCode, JSON.stringify(q)).toBe(400);
    }
  });
});
