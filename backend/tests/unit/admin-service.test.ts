import { describe, expect, it, vi } from "vitest";
import type { AdminStore, AdminUser } from "../../src/domain/admin.js";
import * as service from "../../src/services/admin-service.js";

const admin = { userId: "admin-1", isAdmin: true };
const user = { userId: "user-1", isAdmin: false };
const person: AdminUser = { id: "u2", name: "Ana", email: "ana@ufpe.br", isAdmin: true };

function fakeDeps(overrides: Partial<AdminStore> = {}) {
  const admins = {
    listAdmins: vi.fn(async () => [person]),
    searchUsers: vi.fn(async () => [person]),
    grantAdmin: vi.fn(async () => ({ ok: true, value: { user: person, changed: true } }) as const),
    revokeAdmin: vi.fn(async () => ({ ok: true, value: { user: person, changed: true } }) as const),
    ...overrides,
  } as unknown as AdminStore;
  return { admins };
}

const forbidden = { code: "FORBIDDEN", statusCode: 403 };
const calls: [string, (deps: ReturnType<typeof fakeDeps>, actor: typeof admin) => Promise<unknown>][] = [
  ["listAdmins", (d, a) => service.listAdmins(d, a)],
  ["searchUsers", (d, a) => service.searchUsers(d, a, "ana")],
  ["grantAdmin", (d, a) => service.grantAdmin(d, a, "missing")],
  ["revokeAdmin", (d, a) => service.revokeAdmin(d, a, "user-1")],
];

describe("authorization comes first", () => {
  it.each(calls)("%s refuses a non-admin before touching the store", async (_name, call) => {
    const deps = fakeDeps();
    await expect(call(deps, user)).rejects.toMatchObject(forbidden);
    for (const method of Object.values(deps.admins)) expect(method).not.toHaveBeenCalled();
  });
});

describe("admin service", () => {
  it("lists and searches for an admin", async () => {
    const deps = fakeDeps();
    await expect(service.listAdmins(deps, admin)).resolves.toEqual([person]);
    await expect(service.searchUsers(deps, admin, "ana")).resolves.toEqual([person]);
    expect(deps.admins.searchUsers).toHaveBeenCalledWith("ana");
  });

  it("grants and revokes, returning whether something changed", async () => {
    const same = fakeDeps({ grantAdmin: vi.fn(async () => ({ ok: true, value: { user: person, changed: false } }) as const) });
    await expect(service.grantAdmin(same, admin, "u2")).resolves.toEqual({ user: person, changed: false });
    await expect(service.revokeAdmin(fakeDeps(), admin, "u2")).resolves.toEqual({ user: person, changed: true });
  });

  it("gives the store the institutional rule for who can be promoted", async () => {
    const deps = fakeDeps();
    await service.grantAdmin(deps, admin, "u2");
    const [actorId, targetId, canBeAdmin] = vi.mocked(deps.admins.grantAdmin).mock.calls[0]!;
    expect([actorId, targetId]).toEqual(["admin-1", "u2"]);
    expect(canBeAdmin("ana@ufpe.br")).toBe(true);
    expect(canBeAdmin("ana@cin.ufpe.br")).toBe(true);
    for (const email of ["ana@gmail.com", "ana@sub.ufpe.br", "ana@ufpe.br.evil.com", "ana@ufpe.br@x.com"]) {
      expect(canBeAdmin(email)).toBe(false);
    }
  });

  it("maps USER_NOT_FOUND to 404", async () => {
    const deps = fakeDeps({
      grantAdmin: vi.fn(async () => ({ ok: false, reason: "USER_NOT_FOUND" }) as const),
      revokeAdmin: vi.fn(async () => ({ ok: false, reason: "USER_NOT_FOUND" }) as const),
    });
    for (const call of [service.grantAdmin, service.revokeAdmin]) {
      await expect(call(deps, admin, "x")).rejects.toMatchObject({ code: "USER_NOT_FOUND", statusCode: 404, message: "Usuário não encontrado." });
    }
  });

  it("passes the actor to the store and maps FORBIDDEN (role lost mid-request) to 403", async () => {
    const forbiddenOutcome = async () => ({ ok: false, reason: "FORBIDDEN" }) as const;
    const deps = fakeDeps({ grantAdmin: vi.fn(forbiddenOutcome), revokeAdmin: vi.fn(forbiddenOutcome) });
    for (const call of [service.grantAdmin, service.revokeAdmin]) {
      await expect(call(deps, admin, "u2")).rejects.toMatchObject(forbidden);
    }
    expect(deps.admins.revokeAdmin).toHaveBeenCalledWith("admin-1", "u2");
  });

  it("maps LAST_ADMIN to 409", async () => {
    const deps = fakeDeps({ revokeAdmin: vi.fn(async () => ({ ok: false, reason: "LAST_ADMIN" }) as const) });
    await expect(service.revokeAdmin(deps, admin, "u2")).rejects.toMatchObject({
      code: "LAST_ADMIN",
      statusCode: 409,
      message: "O Gira precisa de pelo menos um administrador.",
    });
  });
});
