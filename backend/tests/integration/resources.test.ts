import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createSessionFactory } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { createAdmin, createBooking, createCoordination, createResource, createUser } from "../support/factories.js";
import { buildTestApp, testEnv } from "./helpers.js";

const prisma = getTestPrisma();
const base = "/api/resources";
const details = { name: "Laboratório 2", description: "Sala de informática" };

beforeEach(() => resetDatabase(prisma));
afterAll(disconnectTestPrisma);

type App = ReturnType<typeof buildTestApp>;
type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function clientFor(userId: string, app: App = buildTestApp()) {
  const session = await (await createSessionFactory(prisma)).login({ userId });
  const cookie = session.headers.get("cookie") ?? "";
  return {
    app,
    call: (method: Method, url: string, payload?: object) =>
      app.inject({ method, url, payload, headers: { cookie, ...(method === "GET" ? {} : { origin: testEnv.FRONTEND_URL }) } }),
  };
}

// The scenario of the old app: a coordination with a manager and one resource, plus another coordination and manager.
async function scenario() {
  const manager = await createUser(prisma);
  const otherManager = await createUser(prisma);
  const coordination = await createCoordination(prisma, { name: "Coordenação B", managerIds: [manager.id] });
  const otherCoordination = await createCoordination(prisma, { name: "Coordenação A", managerIds: [otherManager.id] });
  const resource = await createResource(prisma, coordination.id, { name: "Sala 12" });
  return { manager, otherManager, coordination, otherCoordination, resource };
}

describe("proteção das escritas", () => {
  it("anônimo recebe 401; gestor de outra coordenação recebe 403 e nada muda", async () => {
    const { otherManager, coordination, resource } = await scenario();
    const writes: [Method, string, object | undefined][] = [
      ["POST", base, { coordinationId: coordination.id, ...details, operationalStatus: "AVAILABLE" }],
      ["PATCH", `${base}/${resource.id}`, details],
      ["PATCH", `${base}/${resource.id}/status`, { operationalStatus: "BROKEN" }],
      ["DELETE", `${base}/${resource.id}`, undefined],
    ];
    const anonymous = buildTestApp();
    const { call } = await clientFor(otherManager.id);

    for (const [method, url, payload] of writes) {
      const noSession = await anonymous.inject({ method, url, payload, headers: { origin: testEnv.FRONTEND_URL } });
      expect(noSession.statusCode, `${method} ${url}`).toBe(401);
      const denied = await call(method, url, payload);
      expect(denied.statusCode, `${method} ${url}`).toBe(403);
      expect(denied.json()).toEqual({ code: "FORBIDDEN", message: "Você não tem permissão para esta ação." });
    }
    expect(await prisma.resource.findUnique({ where: { id: resource.id } })).toMatchObject({
      name: resource.name,
      operationalStatus: "AVAILABLE",
    });
    expect(await prisma.resource.count({ where: { coordinationId: coordination.id } })).toBe(1);
  });

  it("coordenação inexistente e coordenação não gerida dão o mesmo 403 no cadastro", async () => {
    const { otherManager, coordination } = await scenario();
    const { call } = await clientFor(otherManager.id);
    const body = { ...details, operationalStatus: "AVAILABLE" };

    const missing = await call("POST", base, { coordinationId: "inexistente", ...body });
    const unmanaged = await call("POST", base, { coordinationId: coordination.id, ...body });

    expect(missing.statusCode).toBe(403);
    expect(unmanaged.statusCode).toBe(403);
    expect(missing.body).toBe(unmanaged.body);
  });

  it("admin sem vínculo recebe 403 em todas as escritas", async () => {
    const { coordination, resource } = await scenario();
    const admin = await createAdmin(prisma);
    const { call } = await clientFor(admin.id);

    expect((await call("POST", base, { coordinationId: coordination.id, ...details, operationalStatus: "AVAILABLE" })).statusCode).toBe(403);
    expect((await call("PATCH", `${base}/${resource.id}`, details)).statusCode).toBe(403);
    expect((await call("PATCH", `${base}/${resource.id}/status`, { operationalStatus: "BROKEN" })).statusCode).toBe(403);
    expect((await call("DELETE", `${base}/${resource.id}`)).statusCode).toBe(403);
  });

  it("gestor revogado perde o acesso na requisição seguinte, com a mesma sessão", async () => {
    const { manager, coordination, resource } = await scenario();
    const admin = await createAdmin(prisma);
    const asManager = await clientFor(manager.id);
    const asAdmin = await clientFor(admin.id);
    expect((await asManager.call("PATCH", `${base}/${resource.id}/status`, { operationalStatus: "BROKEN" })).statusCode).toBe(200);

    const revoked = await asAdmin.call("DELETE", `/api/admin/coordinations/${coordination.id}/managers/${manager.id}`);
    expect(revoked.statusCode).toBe(204);

    expect((await asManager.call("PATCH", `${base}/${resource.id}/status`, { operationalStatus: "AVAILABLE" })).statusCode).toBe(403);
    expect((await asManager.call("GET", `${base}/managed`)).json()).toEqual([]);
    expect(await prisma.resource.findUnique({ where: { id: resource.id } })).toMatchObject({ operationalStatus: "BROKEN" });
  });

  it("a sala não muda de coordenação: coordinationId no PATCH é 400 e o dono vem do banco", async () => {
    const { manager, coordination, otherCoordination, resource } = await scenario();
    const { call } = await clientFor(manager.id);

    const moved = await call("PATCH", `${base}/${resource.id}`, { ...details, coordinationId: otherCoordination.id });
    expect(moved.statusCode).toBe(400);
    expect(moved.json().code).toBe("VALIDATION_ERROR");
    // A manager of A cannot touch a resource of B.
    const resourceOfB = await createResource(prisma, otherCoordination.id);
    expect((await call("PATCH", `${base}/${resourceOfB.id}`, details)).statusCode).toBe(403);
    expect((await prisma.resource.findUniqueOrThrow({ where: { id: resource.id } })).coordinationId).toBe(coordination.id);
    expect(await prisma.resource.findUnique({ where: { id: resourceOfB.id } })).toMatchObject({ name: resourceOfB.name });
  });
});

describe("cadastro", () => {
  it("valida os campos, normaliza os textos e evita recursos duplicados", async () => {
    const { manager, coordination, resource } = await scenario();
    const { call } = await clientFor(manager.id);
    const fields = { coordinationId: coordination.id, ...details, operationalStatus: "IN_MAINTENANCE" };

    const invalid = [
      { coordinationId: "" },
      { name: " " },
      { name: "n".repeat(101) },
      { description: { name: "recurso.txt" } },
      { description: "d".repeat(1001) },
      { operationalStatus: "INVALID" },
      { id: "x" },
    ];
    for (const override of invalid) {
      const res = await call("POST", base, { ...fields, ...override });
      expect(res.statusCode, JSON.stringify(override)).toBe(400);
      expect(res.json().code).toBe("VALIDATION_ERROR");
    }

    const duplicate = await call("POST", base, { ...fields, name: resource.name });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toEqual({
      code: "RESOURCE_NAME_TAKEN",
      message: "Já existe um recurso com esse nome nesta coordenação.",
    });

    const created = await call("POST", base, { ...fields, name: ` ${details.name} `, description: ` ${details.description} ` });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ coordinationId: coordination.id, ...details, operationalStatus: "IN_MAINTENANCE" });
    expect(
      await prisma.resource.findUnique({ where: { coordinationId_name: { coordinationId: coordination.id, name: details.name } } }),
    ).toMatchObject({ ...details, operationalStatus: "IN_MAINTENANCE" });
  });

  it("coordenação arquivada com gestor remanescente: 409 COORDINATION_ARCHIVED", async () => {
    const { manager, coordination } = await scenario();
    await prisma.coordination.update({ where: { id: coordination.id }, data: { isActive: false } });
    const { call } = await clientFor(manager.id);

    const res = await call("POST", base, { coordinationId: coordination.id, name: "Segunda sala", description: "Outra sala", operationalStatus: "AVAILABLE" });

    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("COORDINATION_ARCHIVED");
    expect(await prisma.resource.count({ where: { coordinationId: coordination.id } })).toBe(1);
  });

  it("aceita descrição com quebra de linha e recusa caracteres invisíveis", async () => {
    const { manager, coordination } = await scenario();
    const { call } = await clientFor(manager.id);
    const body = { coordinationId: coordination.id, name: "Sala nova", operationalStatus: "AVAILABLE" };

    const multiline = await call("POST", base, { ...body, description: "Linha 1\nLinha 2" });
    expect(multiline.statusCode).toBe(201);
    expect(multiline.json().description).toBe("Linha 1\nLinha 2");
    for (const description of ["a‮b", "a​b", "a\u0000b"]) {
      expect((await call("POST", base, { ...body, name: `Outra ${randomUUID()}`, description })).statusCode).toBe(400);
    }
  });
});

describe("edição", () => {
  it("edita dados e condição operacional preservando a identidade da sala", async () => {
    const { manager, coordination, resource } = await scenario();
    const duplicate = await createResource(prisma, coordination.id, details);
    const { call } = await clientFor(manager.id);
    const url = `${base}/${resource.id}`;

    for (const override of [{ name: "s" }, { name: "s".repeat(101) }, { description: "x" }, { description: "s".repeat(1001) }]) {
      expect((await call("PATCH", url, { ...details, ...override })).statusCode).toBe(400);
    }
    const taken = await call("PATCH", url, { name: duplicate.name, description: details.description });
    expect(taken.statusCode).toBe(409);
    expect(taken.json().code).toBe("RESOURCE_NAME_TAKEN");
    expect((await call("PATCH", `${url}/status`, {})).statusCode).toBe(400);
    expect((await call("PATCH", `${url}/status`, { operationalStatus: "INVALID" })).statusCode).toBe(400);
    expect((await call("PATCH", `${base}/inexistente`, details)).json().code).toBe("RESOURCE_NOT_FOUND");
    expect((await call("PATCH", `${base}/inexistente/status`, { operationalStatus: "BROKEN" })).statusCode).toBe(404);

    const name = "Laboratório renomeado";
    const renamed = await call("PATCH", url, { name, description: details.description });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ id: resource.id, coordinationId: coordination.id, name });
    const status = await call("PATCH", `${url}/status`, { operationalStatus: "BROKEN" });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toMatchObject({ id: resource.id, operationalStatus: "BROKEN" });
    expect(await prisma.resource.findUnique({ where: { id: resource.id } })).toMatchObject({
      name,
      description: details.description,
      operationalStatus: "BROKEN",
    });
  });
});

describe("exclusão", () => {
  it("só exclui salas sem histórico de reservas", async () => {
    const { manager, coordination, resource } = await scenario();
    const requester = await createUser(prisma);
    const empty = await createResource(prisma, coordination.id, details);
    await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status: "REJECTED" });
    const { call } = await clientFor(manager.id);

    expect((await call("DELETE", `${base}/inexistente`)).json().code).toBe("RESOURCE_NOT_FOUND");
    const blocked = await call("DELETE", `${base}/${resource.id}`);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toEqual({
      code: "RESOURCE_HAS_BOOKINGS",
      message: "Este recurso não pode ser excluído porque possui histórico de reservas.",
    });
    expect(await prisma.resource.findUnique({ where: { id: resource.id } })).toMatchObject({ id: resource.id });

    const deleted = await call("DELETE", `${base}/${empty.id}`);
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe("");
    expect(await prisma.resource.findUnique({ where: { id: empty.id } })).toBeNull();
  });
});

describe("catálogo e área de gestão", () => {
  async function catalogScenario() {
    const { manager, otherManager, coordination, otherCoordination, resource } = await scenario();
    const broken = await createResource(prisma, coordination.id, { name: "Sala quebrada do cenário", operationalStatus: "BROKEN" });
    const archived = await createCoordination(prisma, { name: `Coordenação arquivada ${randomUUID()}`, isActive: false, managerIds: [manager.id] });
    const archivedResource = await createResource(prisma, archived.id, { name: "Sala arquivada do cenário" });
    const user = await createUser(prisma);
    return { manager, otherManager, coordination, otherCoordination, resource, broken, archived, archivedResource, user };
  }

  it("filtra por coordenação e status e esconde as salas de coordenação arquivada", async () => {
    const { manager, coordination, resource, broken, archived, archivedResource } = await catalogScenario();
    const { call } = await clientFor(manager.id);

    const filtered = (await call("GET", `${base}?coordinationId=${coordination.id}&operationalStatus=BROKEN`)).json();
    expect(filtered.resources.map((r: { id: string }) => r.id)).toEqual([broken.id]);
    expect(filtered.resources[0]).toEqual({
      id: broken.id,
      coordinationId: coordination.id,
      name: broken.name,
      description: broken.description,
      operationalStatus: "BROKEN",
      coordinationName: coordination.name,
    });
    expect(filtered.coordinations.map((c: { id: string }) => c.id)).not.toContain(archived.id);

    const none = (await call("GET", `${base}?coordinationId=${coordination.id}&operationalStatus=IN_MAINTENANCE`)).json();
    expect(none.resources).toEqual([]);

    const all = (await call("GET", base)).json();
    const names = all.resources.map((r: { name: string }) => r.name);
    expect(names).toContain(resource.name);
    expect(names).not.toContain(archivedResource.name);
  });

  it("qualquer usuário logado vê o catálogo, ordenado por coordenação e depois por sala", async () => {
    const { coordination, otherCoordination, user } = await catalogScenario();
    await createResource(prisma, otherCoordination.id, { name: "Sala A da outra" });
    const { call } = await clientFor(user.id);

    const res = await call("GET", base);

    expect(res.statusCode).toBe(200);
    const { coordinations, resources } = res.json();
    expect(coordinations.map((c: { id: string }) => c.id)).toEqual([otherCoordination.id, coordination.id]);
    expect(resources.map((r: { coordinationName: string; name: string }) => `${r.coordinationName}|${r.name}`)).toEqual([
      "Coordenação A|Sala A da outra",
      "Coordenação B|Sala 12",
      "Coordenação B|Sala quebrada do cenário",
    ]);
  });

  it("filtro por coordenação arquivada ou inexistente devolve lista vazia; filtros inválidos dão 400", async () => {
    const { user, archived } = await catalogScenario();
    const { call } = await clientFor(user.id);

    for (const id of [archived.id, "inexistente"]) {
      expect((await call("GET", `${base}?coordinationId=${id}`)).json().resources).toEqual([]);
    }
    for (const query of ["operationalStatus=x", "coordinationId=", "coordinationId=a%2Fb", "page=1", "operationalStatus=BROKEN&operationalStatus=AVAILABLE"]) {
      expect((await call("GET", `${base}?${query}`)).statusCode, query).toBe(400);
    }
  });

  it("a área de gestão traz só as coordenações ativas do gestor; quem não gere nada recebe lista vazia", async () => {
    const { manager, otherManager, coordination, resource, broken, archived, user } = await catalogScenario();
    const asManager = await clientFor(manager.id);

    const managed = (await asManager.call("GET", `${base}/managed`)).json();
    expect(managed).toHaveLength(1);
    expect(managed[0].coordination).toEqual({ id: coordination.id, name: coordination.name });
    expect(managed[0].resources.map((r: { id: string }) => r.id)).toEqual([resource.id, broken.id]);
    expect(JSON.stringify(managed)).not.toContain(archived.name);

    const others = (await (await clientFor(otherManager.id)).call("GET", `${base}/managed`)).json();
    expect(others).toHaveLength(1);
    expect(others[0].resources).toEqual([]);
    expect(JSON.stringify(others)).not.toContain(broken.name);

    expect((await (await clientFor(user.id)).call("GET", `${base}/managed`)).json()).toEqual([]);
  });

  it("anônimo recebe 401 nas duas leituras, mesmo com query inválida", async () => {
    const app = buildTestApp();
    for (const url of [base, `${base}/managed`, `${base}?operationalStatus=x`]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(401);
      expect(res.json().code).toBe("UNAUTHENTICATED");
    }
  });
});

describe("ids nos parâmetros", () => {
  it("128 caracteres válidos chegam ao service (404); 129 ou fora do charset dão 400", async () => {
    const { manager } = await scenario();
    const { call } = await clientFor(manager.id);

    expect((await call("DELETE", `${base}/${"a".repeat(128)}`)).statusCode).toBe(404);
    for (const id of ["a".repeat(129), "abc.def", "abc%00"]) {
      expect((await call("DELETE", `${base}/${id}`)).statusCode, id).toBe(400);
    }
  });
});

describe("auditoria", () => {
  it("loga eventos com ids e status, sem nome nem descrição, e a negação com a rota", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildTestApp({ env: { ...testEnv, LOG_LEVEL: "info" }, logStream });
    const { manager, otherManager, coordination } = await scenario();
    const asManager = await clientFor(manager.id, app);
    const name = `Nome Sigiloso ${randomUUID()}`;
    const description = `Descrição sigilosa ${randomUUID()}`;

    const created = (await asManager.call("POST", base, { coordinationId: coordination.id, name, description, operationalStatus: "AVAILABLE" })).json();
    await asManager.call("PATCH", `${base}/${created.id}`, { name: `${name} v2`, description: `${description} v2` });
    await asManager.call("PATCH", `${base}/${created.id}/status`, { operationalStatus: "BROKEN" });
    await asManager.call("DELETE", `${base}/${created.id}`);
    const denied = await clientFor(otherManager.id, app);
    await denied.call("PATCH", `${base}/${created.id}`, details);
    await denied.call("PATCH", `${base}/${(await createResource(prisma, coordination.id)).id}`, { name: "Sigiloso outro", description: "Descrição outra" });

    const logs = lines.join("");
    for (const event of ["resource.created", "resource.updated", "resource.status_changed", "resource.deleted", "authz.denied"]) {
      expect(logs).toContain(`"event":"${event}"`);
    }
    expect(logs).toContain(`"resourceId":"${created.id}"`);
    expect(logs).toContain(`"coordinationId":"${coordination.id}"`);
    expect(logs).toContain('"operationalStatus":"BROKEN"');
    expect(logs).toContain('"route":"/api/resources/:resourceId"');
    for (const secret of [name, description, "Sigiloso outro", "Descrição outra"]) expect(logs).not.toContain(secret);
  });
});

describe("CSRF nas escritas", () => {
  it.each([undefined, "https://outro.ufpe.br", "null"])("recusa as 4 escritas de gestor com Origin %s (403) sem alterar dados", async (origin) => {
    const { manager, coordination, resource } = await scenario();
    const session = await (await createSessionFactory(prisma)).login({ userId: manager.id });
    const headers = { cookie: session.headers.get("cookie") ?? "", ...(origin ? { origin } : {}) };
    const app = buildTestApp();
    const writes: [Method, string, object | undefined][] = [
      ["POST", base, { coordinationId: coordination.id, ...details, operationalStatus: "AVAILABLE" }],
      ["PATCH", `${base}/${resource.id}`, details],
      ["PATCH", `${base}/${resource.id}/status`, { operationalStatus: "BROKEN" }],
      ["DELETE", `${base}/${resource.id}`, undefined],
    ];

    for (const [method, url, payload] of writes) {
      const res = await app.inject({ method, url, payload, headers });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.json().code).toBe("FORBIDDEN");
    }
    expect(await prisma.resource.count()).toBe(1);
    expect(await prisma.resource.findUniqueOrThrow({ where: { id: resource.id } })).toMatchObject({
      name: resource.name,
      operationalStatus: "AVAILABLE",
    });
  });
});

describe("nomes e unicidade", () => {
  it("permite o mesmo nome em coordenações diferentes", async () => {
    const { manager, otherManager, coordination, otherCoordination, resource } = await scenario();
    const body = { description: "Sala de informática", operationalStatus: "AVAILABLE" };
    const sameName = (coordinationId: string) => ({ coordinationId, name: resource.name, ...body });

    const inOther = await (await clientFor(otherManager.id)).call("POST", base, sameName(otherCoordination.id));
    const inSame = await (await clientFor(manager.id)).call("POST", base, sameName(coordination.id));

    expect(inOther.statusCode).toBe(201);
    expect(inSame.statusCode).toBe(409);
    expect(await prisma.resource.count({ where: { name: resource.name } })).toBe(2);
  });

  it("renomear para o próprio nome atual é 200, e só a descrição muda", async () => {
    const { manager, resource } = await scenario();
    const { call } = await clientFor(manager.id);

    const res = await call("PATCH", `${base}/${resource.id}`, { name: resource.name, description: "Descrição atualizada" });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: resource.id, name: resource.name, description: "Descrição atualizada" });
  });

  it("renomear usa o nome já normalizado: ' Sala 12 ' é o próprio nome", async () => {
    const { manager, resource } = await scenario();
    const { call } = await clientFor(manager.id);

    const res = await call("PATCH", `${base}/${resource.id}`, { name: `  ${resource.name}  `, description: details.description });

    expect(res.statusCode).toBe(200);
    expect(res.json().name).toBe(resource.name);
  });

  it.each(["a\nb", "ab\u0000", "a​b", "ab‮", "a\tb"])("recusa nome %j no cadastro e na edição", async (name) => {
    const { manager, coordination, resource } = await scenario();
    const { call } = await clientFor(manager.id);

    const created = await call("POST", base, { coordinationId: coordination.id, name, description: details.description, operationalStatus: "AVAILABLE" });
    const edited = await call("PATCH", `${base}/${resource.id}`, { name, description: details.description });

    expect(created.statusCode).toBe(400);
    expect(edited.statusCode).toBe(400);
    expect(await prisma.resource.count()).toBe(1);
    expect(await prisma.resource.findUniqueOrThrow({ where: { id: resource.id } })).toMatchObject({ name: resource.name });
  });

  it("descrição com quebra de linha é aceita também na edição", async () => {
    const { manager, resource } = await scenario();
    const { call } = await clientFor(manager.id);

    const res = await call("PATCH", `${base}/${resource.id}`, { name: resource.name, description: "Linha 1\r\nLinha 2\tcom tab" });

    expect(res.statusCode).toBe(200);
    expect(res.json().description).toBe("Linha 1\r\nLinha 2\tcom tab");
  });

  it("campo extra no PATCH, no status ou no POST é 400 e nada muda", async () => {
    const { manager, coordination, otherCoordination, resource } = await scenario();
    const { call } = await clientFor(manager.id);
    const url = `${base}/${resource.id}`;

    for (const extra of [{ id: "x" }, { coordinationId: otherCoordination.id }, { operationalStatus: "BROKEN" }]) {
      expect((await call("PATCH", url, { ...details, ...extra })).statusCode, JSON.stringify(extra)).toBe(400);
    }
    expect((await call("PATCH", `${url}/status`, { operationalStatus: "BROKEN", coordinationId: otherCoordination.id })).statusCode).toBe(400);
    expect((await call("POST", base, { coordinationId: coordination.id, ...details, operationalStatus: "AVAILABLE", id: "x" })).statusCode).toBe(400);
    expect(await prisma.resource.findUniqueOrThrow({ where: { id: resource.id } })).toMatchObject({
      name: resource.name,
      coordinationId: coordination.id,
      operationalStatus: "AVAILABLE",
    });
  });
});

describe("exclusão: reserva de qualquer status bloqueia", () => {
  it.each(["PENDING", "APPROVED", "REJECTED", "CANCELED"] as const)("reserva %s bloqueia e nada é apagado", async (status) => {
    const { manager, coordination, resource } = await scenario();
    const sibling = await createResource(prisma, coordination.id, details);
    const requester = await createUser(prisma);
    const booking = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status });
    const { call } = await clientFor(manager.id);

    const res = await call("DELETE", `${base}/${resource.id}`);

    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("RESOURCE_HAS_BOOKINGS");
    expect(await prisma.resource.count({ where: { id: { in: [resource.id, sibling.id] } } })).toBe(2);
    expect(await prisma.booking.findUnique({ where: { id: booking.id } })).toMatchObject({ status });
  });
});

describe("coordenação arquivada", () => {
  it("some do catálogo e da área do gestor, inclusive das opções de filtro", async () => {
    const { manager, coordination, resource } = await scenario();
    const asManager = await clientFor(manager.id);
    expect((await asManager.call("GET", base)).json().resources.map((r: { id: string }) => r.id)).toEqual([resource.id]);

    await prisma.coordination.update({ where: { id: coordination.id }, data: { isActive: false } });

    const catalog = (await asManager.call("GET", base)).json();
    expect(catalog.resources).toEqual([]);
    expect(catalog.coordinations.map((c: { id: string }) => c.id)).not.toContain(coordination.id);
    expect((await asManager.call("GET", `${base}/managed`)).json()).toEqual([]);
  });

  it("edição e status não checam coordenação ativa (paridade): o gestor remanescente ainda edita", async () => {
    const { manager, coordination, resource } = await scenario();
    await prisma.coordination.update({ where: { id: coordination.id }, data: { isActive: false } });
    const { call } = await clientFor(manager.id);

    expect((await call("PATCH", `${base}/${resource.id}/status`, { operationalStatus: "BROKEN" })).statusCode).toBe(200);
  });
});

describe("concorrência: cadastro × arquivamento", () => {
  it.each(Array.from({ length: 5 }, (_, i) => i))("nunca deixa sala nova em coordenação arquivada (rodada %i)", async () => {
    const manager = await createUser(prisma);
    const coordination = await createCoordination(prisma, { managerIds: [manager.id] });
    const admin = await createAdmin(prisma);
    const asManager = await clientFor(manager.id);
    const asAdmin = await clientFor(admin.id);

    const [create, archive] = await Promise.all([
      asManager.call("POST", base, { coordinationId: coordination.id, ...details, operationalStatus: "AVAILABLE" }),
      asAdmin.call("POST", `/api/admin/coordinations/${coordination.id}/archive`),
    ]);

    expect([201, 403, 409]).toContain(create.statusCode);
    expect([200, 409]).toContain(archive.statusCode);
    // A 201 means the create committed before the archive took the row lock; a refusal must leave no resource behind.
    const resources = await prisma.resource.count({ where: { coordinationId: coordination.id } });
    expect(resources).toBe(create.statusCode === 201 ? 1 : 0);
  });
});
