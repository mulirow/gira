import { describe, expect, it, vi } from "vitest";
import type { ResourceStore, ResourceView } from "../../src/domain/resource.js";
import * as service from "../../src/services/resource-service.js";

const manager = { userId: "manager-1", isAdmin: false };
const admin = { userId: "admin-1", isAdmin: true };

const resource: ResourceView = {
  id: "r1",
  coordinationId: "c1",
  name: "Sala 12",
  description: "Sala de aula",
  operationalStatus: "AVAILABLE",
};
const details = { name: "Sala 13", description: "Outra descrição" };
const newResource = { coordinationId: "c1", ...details, operationalStatus: "AVAILABLE" as const };

function fakeDeps(options: { managedIds?: string[]; store?: Partial<ResourceStore> } = {}) {
  const resources = {
    catalog: vi.fn(async () => ({ coordinations: [], resources: [] })),
    listManaged: vi.fn(async () => []),
    findById: vi.fn(async () => resource),
    create: vi.fn(async () => ({ ok: true, value: resource }) as const),
    update: vi.fn(async () => ({ ok: true, value: resource }) as const),
    updateStatus: vi.fn(async () => ({ ok: true, value: resource }) as const),
    delete: vi.fn(async () => ({ ok: true, value: null }) as const),
    ...options.store,
  } as unknown as ResourceStore;
  const users = { managedCoordinationIds: vi.fn(async () => options.managedIds ?? ["c1"]) };
  return { resources, users };
}

const forbidden = { code: "FORBIDDEN", statusCode: 403 };

describe("catalog and managed area", () => {
  it("the catalog only needs a logged user: no manager lookup", async () => {
    const deps = fakeDeps({ managedIds: [] });
    await service.listCatalog(deps, admin, { operationalStatus: "BROKEN" });
    expect(deps.resources.catalog).toHaveBeenCalledWith({ operationalStatus: "BROKEN" });
    expect(deps.users.managedCoordinationIds).not.toHaveBeenCalled();
  });

  it("the managed area uses the ids of the actor, read now, and is empty without links", async () => {
    const deps = fakeDeps({ managedIds: ["c1", "c2"] });
    await service.listManagedResources(deps, manager);
    expect(deps.users.managedCoordinationIds).toHaveBeenCalledWith("manager-1");
    expect(deps.resources.listManaged).toHaveBeenCalledWith(["c1", "c2"]);
  });
});

describe("createResource", () => {
  it("creates in a managed coordination", async () => {
    const deps = fakeDeps();
    await expect(service.createResource(deps, manager, newResource)).resolves.toEqual(resource);
    expect(deps.resources.create).toHaveBeenCalledWith(newResource);
  });

  it.each([
    ["an admin without links", admin, []],
    ["a manager of another coordination", manager, ["c2"]],
    ["nobody (unknown or missing coordination looks the same)", manager, []],
  ])("403 for %s, and the store is never touched", async (_name, actor, managedIds) => {
    const boom = () => {
      throw new Error("store must not be called");
    };
    const deps = fakeDeps({ managedIds, store: { create: boom, findById: boom } as Partial<ResourceStore> });
    await expect(service.createResource(deps, actor, newResource)).rejects.toMatchObject(forbidden);
  });

  it.each([
    ["COORDINATION_ARCHIVED", "COORDINATION_ARCHIVED", 409],
    ["NAME_TAKEN", "RESOURCE_NAME_TAKEN", 409],
  ] as const)("maps %s to %s (%i)", async (reason, code, statusCode) => {
    const deps = fakeDeps({ store: { create: vi.fn(async () => ({ ok: false, reason }) as const) } });
    await expect(service.createResource(deps, manager, newResource)).rejects.toMatchObject({ code, statusCode });
  });

  it("a coordination deleted in the meantime is a plain 403", async () => {
    const deps = fakeDeps({ store: { create: vi.fn(async () => ({ ok: false, reason: "NOT_FOUND" }) as const) } });
    await expect(service.createResource(deps, manager, newResource)).rejects.toMatchObject(forbidden);
  });

  it("does not echo the name in the duplicate message", async () => {
    const deps = fakeDeps({ store: { create: vi.fn(async () => ({ ok: false, reason: "NAME_TAKEN" }) as const) } });
    const error = await service.createResource(deps, manager, { ...newResource, name: "SEGREDO" }).catch((e: unknown) => e);
    expect((error as Error).message).not.toContain("SEGREDO");
  });
});

const writes: [string, (deps: ReturnType<typeof fakeDeps>, actor: typeof manager) => Promise<unknown>][] = [
  ["update", (d, a) => service.updateResource(d, a, { resourceId: "r1", ...details })],
  ["status", (d, a) => service.updateResourceStatus(d, a, { resourceId: "r1", operationalStatus: "BROKEN" })],
  ["delete", (d, a) => service.deleteResource(d, a, { resourceId: "r1" })],
];

describe.each(writes)("%s", (_name, call) => {
  it("works for a manager of the owning coordination", async () => {
    await expect(call(fakeDeps(), manager)).resolves.not.toThrow();
  });

  it("404 when the resource does not exist, before any authorization", async () => {
    const deps = fakeDeps({ store: { findById: vi.fn(async () => null) } });
    await expect(call(deps, manager)).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND", statusCode: 404 });
    expect(deps.users.managedCoordinationIds).not.toHaveBeenCalled();
  });

  it.each([
    ["a manager of another coordination", manager, ["c2"]],
    ["an admin who is not a manager", admin, []],
    ["a revoked manager", manager, []],
  ])("403 for %s, and nothing is written", async (_label, actor, managedIds) => {
    const deps = fakeDeps({ managedIds });
    await expect(call(deps, actor)).rejects.toMatchObject(forbidden);
    expect(deps.resources.update).not.toHaveBeenCalled();
    expect(deps.resources.updateStatus).not.toHaveBeenCalled();
    expect(deps.resources.delete).not.toHaveBeenCalled();
  });

  it("uses the coordination read from the database (not a client value) on the write", async () => {
    const deps = fakeDeps();
    await call(deps, manager);
    const store = deps.resources as unknown as Record<string, ReturnType<typeof vi.fn>>;
    const written = [store.update, store.updateStatus, store.delete].find((fn) => fn?.mock.calls.length);
    expect(written?.mock.calls[0]?.slice(0, 2)).toEqual(["r1", "c1"]);
  });

  it("a write that finds the row gone (concurrent delete) is 404, not 500", async () => {
    const gone = vi.fn(async () => ({ ok: false, reason: "NOT_FOUND" }) as const);
    const deps = fakeDeps({ store: { update: gone, updateStatus: gone, delete: gone } });
    await expect(call(deps, manager)).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND", statusCode: 404 });
  });
});

describe("domain failures", () => {
  it("update: duplicate name → 409 RESOURCE_NAME_TAKEN", async () => {
    const deps = fakeDeps({ store: { update: vi.fn(async () => ({ ok: false, reason: "NAME_TAKEN" }) as const) } });
    await expect(service.updateResource(deps, manager, { resourceId: "r1", ...details })).rejects.toMatchObject({
      code: "RESOURCE_NAME_TAKEN",
      statusCode: 409,
    });
  });

  it("delete: bookings → 409 RESOURCE_HAS_BOOKINGS with the contract message", async () => {
    const deps = fakeDeps({ store: { delete: vi.fn(async () => ({ ok: false, reason: "HAS_BOOKINGS" }) as const) } });
    const error = await service.deleteResource(deps, manager, { resourceId: "r1" }).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "RESOURCE_HAS_BOOKINGS", statusCode: 409 });
    expect((error as Error).message).toBe("Este recurso não pode ser excluído porque possui histórico de reservas.");
  });

  it("delete returns the coordination for the audit log", async () => {
    await expect(service.deleteResource(fakeDeps(), manager, { resourceId: "r1" })).resolves.toEqual({ coordinationId: "c1" });
  });
});
