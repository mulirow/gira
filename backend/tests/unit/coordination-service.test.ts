import { describe, expect, it, vi } from "vitest";
import type { CoordinationRepository, CoordinationView } from "../../src/repositories/coordination-repository.js";
import * as service from "../../src/services/coordination-service.js";

const admin = { userId: "admin-1", isAdmin: true };
const user = { userId: "user-1", isAdmin: false };
const now = new Date("2030-01-01T12:00:00Z");

const view: CoordinationView = { id: "c1", name: "Design", isActive: true, resourceCount: 0, managers: [] };
const archivedView = { ...view, isActive: false };

function fakeDeps(overrides: Partial<CoordinationRepository> = {}, userExists = true) {
  const coordinations = {
    list: vi.fn(async () => [view]),
    findById: vi.fn(async () => view),
    create: vi.fn(async () => ({ ok: true, value: view }) as const),
    rename: vi.fn(async () => ({ ok: true, value: view }) as const),
    archive: vi.fn(async () => ({ ok: true, value: archivedView }) as const),
    restore: vi.fn(async () => ({ ok: true, value: view }) as const),
    delete: vi.fn(async () => ({ ok: true, value: null }) as const),
    assignManager: vi.fn(async () => ({ ok: true, value: null }) as const),
    revokeManager: vi.fn(async () => undefined),
    searchManagerCandidates: vi.fn(async () => []),
    ...overrides,
  } as unknown as CoordinationRepository;
  const users = { exists: vi.fn(async () => userExists) };
  return { coordinations, users, now: () => now };
}

// Repositories that blow up if touched: proves the admin check comes first.
function explodingDeps() {
  const boom = () => {
    throw new Error("repository must not be called");
  };
  const coordinations = new Proxy({}, { get: () => boom }) as unknown as CoordinationRepository;
  return { coordinations, users: { exists: boom }, now: () => now };
}

const forbidden = { code: "FORBIDDEN", statusCode: 403 };
const calls: [string, (deps: ReturnType<typeof fakeDeps>, actor: typeof admin) => Promise<unknown>][] = [
  ["list", (d, a) => service.listCoordinations(d, a)],
  ["create", (d, a) => service.createCoordination(d, a, { name: "X" })],
  ["rename", (d, a) => service.renameCoordination(d, a, { coordinationId: "c1", name: "X" })],
  ["archive", (d, a) => service.archiveCoordination(d, a, { coordinationId: "c1" })],
  ["restore", (d, a) => service.restoreCoordination(d, a, { coordinationId: "c1" })],
  ["delete", (d, a) => service.deleteCoordination(d, a, { coordinationId: "c1" })],
  ["candidates", (d, a) => service.findManagerCandidates(d, a, { coordinationId: "c1", query: "ab" })],
  ["assign", (d, a) => service.assignManager(d, a, { coordinationId: "c1", userId: "u1" })],
  ["revoke", (d, a) => service.revokeManager(d, a, { coordinationId: "c1", userId: "u1" })],
];

describe("authorization", () => {
  it.each(calls)("%s: non-admin gets 403 before any repository call", async (_name, call) => {
    await expect(call(explodingDeps() as never, user)).rejects.toMatchObject(forbidden);
  });

  it.each(calls)("%s: admin is allowed", async (_name, call) => {
    await expect(call(fakeDeps(), admin)).resolves.not.toThrow();
  });
});

describe("createCoordination", () => {
  it("returns the created coordination", async () => {
    const deps = fakeDeps();
    await expect(service.createCoordination(deps, admin, { name: "Design" })).resolves.toEqual(view);
    expect(deps.coordinations.create).toHaveBeenCalledWith("Design");
  });

  it("maps a duplicate name to 409 COORDINATION_NAME_TAKEN without echoing the name", async () => {
    const deps = fakeDeps({ create: vi.fn(async () => ({ ok: false, reason: "NAME_TAKEN" }) as const) });
    const error = await service.createCoordination(deps, admin, { name: "SEGREDO" }).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "COORDINATION_NAME_TAKEN", statusCode: 409 });
    expect((error as Error).message).not.toContain("SEGREDO");
  });
});

describe("renameCoordination", () => {
  it.each([
    ["NOT_FOUND", "COORDINATION_NOT_FOUND", 404],
    ["ARCHIVED", "COORDINATION_ARCHIVED", 409],
    ["NAME_TAKEN", "COORDINATION_NAME_TAKEN", 409],
  ] as const)("maps %s to %s (%i)", async (reason, code, statusCode) => {
    const deps = fakeDeps({ rename: vi.fn(async () => ({ ok: false, reason }) as const) });
    await expect(service.renameCoordination(deps, admin, { coordinationId: "c1", name: "X" })).rejects.toMatchObject({
      code,
      statusCode,
    });
  });
});

describe("archiveCoordination", () => {
  it("passes the injected now to the repository", async () => {
    const deps = fakeDeps();
    await expect(service.archiveCoordination(deps, admin, { coordinationId: "c1" })).resolves.toEqual(archivedView);
    expect(deps.coordinations.archive).toHaveBeenCalledWith("c1", now);
  });

  it.each([
    ["NOT_FOUND", "COORDINATION_NOT_FOUND", 404],
    ["ARCHIVED", "COORDINATION_ARCHIVED", 409],
    ["HAS_ACTIVE_BOOKINGS", "COORDINATION_HAS_ACTIVE_BOOKINGS", 409],
  ] as const)("maps %s to %s (%i)", async (reason, code, statusCode) => {
    const deps = fakeDeps({ archive: vi.fn(async () => ({ ok: false, reason }) as const) });
    await expect(service.archiveCoordination(deps, admin, { coordinationId: "c1" })).rejects.toMatchObject({ code, statusCode });
  });

  it("uses the contract message for active bookings", async () => {
    const deps = fakeDeps({ archive: vi.fn(async () => ({ ok: false, reason: "HAS_ACTIVE_BOOKINGS" }) as const) });
    await expect(service.archiveCoordination(deps, admin, { coordinationId: "c1" })).rejects.toThrow(
      "A coordenação só pode ser arquivada quando as solicitações pendentes e as reservas em andamento ou futuras forem resolvidas.",
    );
  });
});

describe("restoreCoordination", () => {
  it.each([
    ["NOT_FOUND", "COORDINATION_NOT_FOUND", 404],
    ["NOT_ARCHIVED", "COORDINATION_NOT_ARCHIVED", 409],
  ] as const)("maps %s to %s (%i)", async (reason, code, statusCode) => {
    const deps = fakeDeps({ restore: vi.fn(async () => ({ ok: false, reason }) as const) });
    await expect(service.restoreCoordination(deps, admin, { coordinationId: "c1" })).rejects.toMatchObject({ code, statusCode });
  });
});

describe("deleteCoordination", () => {
  it.each([
    ["NOT_FOUND", "COORDINATION_NOT_FOUND", 404],
    ["HAS_BOOKINGS", "COORDINATION_HAS_BOOKINGS", 409],
  ] as const)("maps %s to %s (%i)", async (reason, code, statusCode) => {
    const deps = fakeDeps({ delete: vi.fn(async () => ({ ok: false, reason }) as const) });
    await expect(service.deleteCoordination(deps, admin, { coordinationId: "c1" })).rejects.toMatchObject({ code, statusCode });
  });
});

describe("findManagerCandidates", () => {
  it("searches an active coordination", async () => {
    const deps = fakeDeps({ searchManagerCandidates: vi.fn(async () => [{ id: "u1", name: "Ana", email: "a@ufpe.br" }]) });
    await expect(service.findManagerCandidates(deps, admin, { coordinationId: "c1", query: "an" })).resolves.toHaveLength(1);
    expect(deps.coordinations.searchManagerCandidates).toHaveBeenCalledWith("c1", "an");
  });

  it("404 when the coordination does not exist, 409 when archived (and never searches)", async () => {
    const missing = fakeDeps({ findById: vi.fn(async () => null) });
    await expect(service.findManagerCandidates(missing, admin, { coordinationId: "c1", query: "an" })).rejects.toMatchObject({
      code: "COORDINATION_NOT_FOUND",
    });
    const archived = fakeDeps({ findById: vi.fn(async () => archivedView) });
    await expect(service.findManagerCandidates(archived, admin, { coordinationId: "c1", query: "an" })).rejects.toMatchObject({
      code: "COORDINATION_ARCHIVED",
    });
    expect(missing.coordinations.searchManagerCandidates).not.toHaveBeenCalled();
    expect(archived.coordinations.searchManagerCandidates).not.toHaveBeenCalled();
  });
});

describe("assignManager", () => {
  const input = { coordinationId: "c1", userId: "u1" };

  it("404 coordination, 409 archived, 404 user (checked in that order)", async () => {
    await expect(service.assignManager(fakeDeps({ findById: vi.fn(async () => null) }), admin, input)).rejects.toMatchObject({
      code: "COORDINATION_NOT_FOUND",
    });
    await expect(service.assignManager(fakeDeps({ findById: vi.fn(async () => archivedView) }), admin, input)).rejects.toMatchObject({
      code: "COORDINATION_ARCHIVED",
    });
    await expect(service.assignManager(fakeDeps({}, false), admin, input)).rejects.toMatchObject({
      code: "USER_NOT_FOUND",
      statusCode: 404,
    });
  });

  it.each([
    ["NOT_FOUND", "COORDINATION_NOT_FOUND"],
    ["ARCHIVED", "COORDINATION_ARCHIVED"],
    ["USER_NOT_FOUND", "USER_NOT_FOUND"],
  ] as const)("maps a race outcome %s to %s", async (reason, code) => {
    const deps = fakeDeps({ assignManager: vi.fn(async () => ({ ok: false, reason }) as const) });
    await expect(service.assignManager(deps, admin, input)).rejects.toMatchObject({ code });
  });
});

describe("revokeManager", () => {
  it("is idempotent: it does not check that the link exists", async () => {
    const deps = fakeDeps({ findById: vi.fn(async () => null) });
    await expect(service.revokeManager(deps, admin, { coordinationId: "gone", userId: "u1" })).resolves.toBeUndefined();
    expect(deps.coordinations.revokeManager).toHaveBeenCalledWith("gone", "u1");
  });
});
