import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";
import { headers } from "next/headers";
import {
  archiveCoordination,
  assignCoordinationManager,
  createCoordination,
  deleteCoordination,
  restoreCoordination,
  revokeCoordinationManager,
  updateCoordination,
} from "@/app/(protected)/admin/spaces/actions";
import {
  createResource,
  deleteResource,
  updateResourceDetails,
  updateResourceStatus,
} from "@/app/(protected)/resources/actions";
import { prisma } from "@/lib/prisma";
import { createAdministrator } from "../support/admin-fixture";
import { bookingSessions, createBookingFixture, futureBookingPeriod, testPrisma } from "../support/booking-fixture";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect(location: string): never {
    throw new Error(location);
  },
}));

beforeEach(() => {
  vi.mocked(headers).mockResolvedValue(new Headers());
});

afterAll(async () => {
  await Promise.all([testPrisma.$disconnect(), prisma.$disconnect()]);
});

async function signInAs(userId: string) {
  const sessions = await bookingSessions();
  vi.mocked(headers).mockResolvedValue(await sessions.getAuthHeaders({ userId }));
}

async function signInAsAdmin() {
  const administrator = await createAdministrator();
  await signInAs(administrator.id);
}

function form(fields: Record<string, string | File> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

function adminResult(result: string, coordinationId?: string) {
  const query = new URLSearchParams({ result });
  if (coordinationId) query.set("coordinationId", coordinationId);
  return `/admin/spaces?${query}`;
}

function resourceResult(result: string) {
  return `/resources/manage?result=${result}`;
}

describe("administração de coordenações", () => {
  test("exige uma sessão de administrador para qualquer alteração", async () => {
    const actions = [
      createCoordination, updateCoordination, assignCoordinationManager,
      revokeCoordinationManager, archiveCoordination, restoreCoordination, deleteCoordination,
    ];
    for (const action of actions) {
      await expect(action(form())).rejects.toHaveProperty("message", "/login");
    }

    const { managerId } = await createBookingFixture();
    await signInAs(managerId);
    for (const action of actions) {
      await expect(action(form())).rejects.toHaveProperty("message", "/dashboard");
    }
  });

  test("cadastra com nome normalizado e recusa nomes inválidos ou repetidos", async () => {
    const { coordination } = await createBookingFixture();
    await signInAsAdmin();

    for (const name of [" ", "x".repeat(101), new File(["nome"], "nome.txt")]) {
      await expect(createCoordination(form({ name }))).rejects.toHaveProperty("message", adminResult("invalid-name"));
    }

    await expect(createCoordination(form({ name: coordination.name })))
      .rejects.toHaveProperty("message", adminResult("name-taken"));

    const name = `Nova ${coordination.id}`;
    await expect(createCoordination(form({ name: `  ${name}  ` }))).rejects.toThrow("/admin/spaces?result=created&coordinationId=");
    await expect(testPrisma.coordination.findUnique({ where: { name } })).resolves.toMatchObject({ name, isActive: true });
  });

  test("renomeia uma coordenação ativa e preserva nomes quando a alteração falha", async () => {
    const { coordination } = await createBookingFixture();
    const duplicate = await testPrisma.coordination.create({ data: { name: `Já cadastrada ${coordination.id}` } });
    const archived = await testPrisma.coordination.create({
      data: { name: `Arquivada ${coordination.id}`, isActive: false },
    });
    await signInAsAdmin();

    await expect(updateCoordination(form({ name: "Válido" })))
      .rejects.toHaveProperty("message", adminResult("invalid-name"));
    for (const name of ["x", "x".repeat(101)]) {
      await expect(updateCoordination(form({ coordinationId: coordination.id, name })))
        .rejects.toHaveProperty("message", adminResult("invalid-name", coordination.id));
    }
    await expect(updateCoordination(form({ coordinationId: archived.id, name: "Novo nome" })))
      .rejects.toHaveProperty("message", adminResult("unavailable", archived.id));
    await expect(updateCoordination(form({ coordinationId: coordination.id, name: duplicate.name })))
      .rejects.toHaveProperty("message", adminResult("name-taken", coordination.id));

    const name = `Renomeada ${coordination.id}`;
    await expect(updateCoordination(form({ coordinationId: coordination.id, name: ` ${name} ` })))
      .rejects.toHaveProperty("message", adminResult("updated", coordination.id));
    await expect(testPrisma.coordination.findUnique({ where: { id: coordination.id } }))
      .resolves.toMatchObject({ name });
    await expect(testPrisma.coordination.findUnique({ where: { id: archived.id } }))
      .resolves.toMatchObject({ name: archived.name });
  });

  test("atribui e revoga gestores de forma idempotente", async () => {
    const { coordination, otherManagerId } = await createBookingFixture();
    await signInAsAdmin();

    const where = { coordinationId: coordination.id, managerId: otherManagerId };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(assignCoordinationManager(form(where)))
        .rejects.toHaveProperty("message", adminResult("manager-assigned", coordination.id));
    }
    await expect(testPrisma.coordinationManager.count({ where })).resolves.toBe(1);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(revokeCoordinationManager(form(where)))
        .rejects.toHaveProperty("message", adminResult("manager-revoked", coordination.id));
    }
    await expect(testPrisma.coordinationManager.count({ where })).resolves.toBe(0);
  });

  test("rejeita atribuição incompleta, usuário inexistente e coordenação arquivada", async () => {
    const { coordination, otherManagerId } = await createBookingFixture();
    await signInAsAdmin();

    await expect(assignCoordinationManager(form({ managerId: otherManagerId })))
      .rejects.toHaveProperty("message", adminResult("unavailable"));
    await expect(assignCoordinationManager(form({ coordinationId: coordination.id })))
      .rejects.toHaveProperty("message", adminResult("unavailable", coordination.id));
    await expect(revokeCoordinationManager(form({ managerId: otherManagerId })))
      .rejects.toHaveProperty("message", adminResult("unavailable"));
    await expect(revokeCoordinationManager(form({ coordinationId: coordination.id })))
      .rejects.toHaveProperty("message", adminResult("unavailable", coordination.id));
    await expect(assignCoordinationManager(form({ coordinationId: coordination.id, managerId: "inexistente" })))
      .rejects.toHaveProperty("message", adminResult("unavailable", coordination.id));

    await testPrisma.coordination.update({ where: { id: coordination.id }, data: { isActive: false } });
    await expect(assignCoordinationManager(form({ coordinationId: coordination.id, managerId: otherManagerId })))
      .rejects.toHaveProperty("message", adminResult("unavailable", coordination.id));
    await expect(testPrisma.coordinationManager.count({ where: { coordinationId: coordination.id, managerId: otherManagerId } }))
      .resolves.toBe(0);
  });

  test.each(["PENDING", "APPROVED"] as const)("protege o arquivamento diante de reserva %s", async (status) => {
    const { coordination, resource, requesterId } = await createBookingFixture();
    await testPrisma.booking.create({
      data: { resourceId: resource.id, userId: requesterId, status, ...futureBookingPeriod() },
    });
    await signInAsAdmin();

    await expect(archiveCoordination(form({ coordinationId: coordination.id })))
      .rejects.toHaveProperty("message", adminResult("has-bookings", coordination.id));
    await expect(testPrisma.coordination.findUnique({ where: { id: coordination.id } }))
      .resolves.toMatchObject({ isActive: true });
    await expect(testPrisma.coordinationManager.count({ where: { coordinationId: coordination.id } })).resolves.toBe(1);
  });

  test("arquiva sem excluir o histórico e restaura sem reatribuir gestores", async () => {
    const { coordination, resource, requesterId } = await createBookingFixture();
    const booking = await testPrisma.booking.create({
      data: {
        resourceId: resource.id, userId: requesterId, status: "APPROVED",
        startsAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        endsAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    });
    await signInAsAdmin();
    const formData = form({ coordinationId: coordination.id });

    await expect(archiveCoordination(formData)).rejects.toHaveProperty("message", adminResult("archived", coordination.id));
    await expect(testPrisma.coordination.findUnique({ where: { id: coordination.id } }))
      .resolves.toMatchObject({ isActive: false });
    await expect(testPrisma.booking.findUnique({ where: { id: booking.id } }))
      .resolves.toMatchObject({ status: "APPROVED" });
    await expect(archiveCoordination(formData)).rejects.toHaveProperty("message", adminResult("unavailable", coordination.id));

    await expect(restoreCoordination(formData)).rejects.toHaveProperty("message", adminResult("restored", coordination.id));
    await expect(testPrisma.coordination.findUnique({ where: { id: coordination.id } }))
      .resolves.toMatchObject({ isActive: true });
    await expect(testPrisma.coordinationManager.count({ where: { coordinationId: coordination.id } })).resolves.toBe(0);
    await expect(restoreCoordination(formData)).rejects.toHaveProperty("message", adminResult("unavailable", coordination.id));
  });

  test("exclui coordenação e recursos sem histórico, preservando os que têm reservas", async () => {
    const protectedFixture = await createBookingFixture();
    const empty = await createBookingFixture();
    await testPrisma.booking.create({
      data: {
        resourceId: protectedFixture.resource.id, userId: protectedFixture.requesterId,
        status: "CANCELED", ...futureBookingPeriod(),
      },
    });
    await signInAsAdmin();

    for (const action of [archiveCoordination, restoreCoordination, deleteCoordination]) {
      await expect(action(form())).rejects.toHaveProperty("message", adminResult("unavailable"));
    }
    await expect(deleteCoordination(form({ coordinationId: "inexistente" })))
      .rejects.toHaveProperty("message", adminResult("unavailable", "inexistente"));
    await expect(deleteCoordination(form({ coordinationId: protectedFixture.coordination.id })))
      .rejects.toHaveProperty("message", adminResult("space-has-bookings", protectedFixture.coordination.id));
    await expect(testPrisma.resource.findUnique({ where: { id: protectedFixture.resource.id } }))
      .resolves.toMatchObject({ id: protectedFixture.resource.id });

    await expect(deleteCoordination(form({ coordinationId: empty.coordination.id })))
      .rejects.toHaveProperty("message", adminResult("deleted", empty.coordination.id));
    await expect(testPrisma.coordination.findUnique({ where: { id: empty.coordination.id } })).resolves.toBeNull();
    await expect(testPrisma.resource.findUnique({ where: { id: empty.resource.id } })).resolves.toBeNull();
    await expect(testPrisma.coordinationManager.count({ where: { coordinationId: empty.coordination.id } }))
      .resolves.toBe(0);
  });
});

describe("gestão de recursos", () => {
  const details = { name: "Laboratório 2", description: "Sala de informática" };

  test("protege todas as ações de quem não tem sessão nem vínculo com a coordenação", async () => {
    const { coordination, otherManagerId, resource } = await createBookingFixture();
    const actions = [
      [createResource, form({ coordinationId: coordination.id, ...details, operationalStatus: "AVAILABLE" })],
      [updateResourceDetails, form({ resourceId: resource.id, ...details })],
      [updateResourceStatus, form({ resourceId: resource.id, operationalStatus: "BROKEN" })],
      [deleteResource, form({ resourceId: resource.id })],
    ] as const;
    for (const [action, input] of actions) {
      await expect(action(input)).rejects.toHaveProperty("message", "/login");
    }

    await signInAs(otherManagerId);
    for (const [action, input] of actions) {
      await expect(action(input)).rejects.toHaveProperty("message", resourceResult("unavailable"));
    }
    await expect(testPrisma.resource.findUnique({ where: { id: resource.id } }))
      .resolves.toMatchObject({ name: resource.name, operationalStatus: "AVAILABLE" });
    await expect(testPrisma.resource.count({ where: { coordinationId: coordination.id } })).resolves.toBe(1);
  });

  test("valida os campos, normaliza os textos e evita recursos duplicados", async () => {
    const { coordination, managerId, resource } = await createBookingFixture();
    await signInAs(managerId);
    const fields = { coordinationId: coordination.id, ...details, operationalStatus: "IN_MAINTENANCE" };
    const invalidFields = [
      { coordinationId: "" }, { name: " " }, { name: "n".repeat(101) },
      { description: new File(["descrição"], "recurso.txt") }, { description: "d".repeat(1001) },
      { operationalStatus: "INVALID" },
    ];
    for (const overrides of invalidFields) {
      await expect(createResource(form({ ...fields, ...overrides })))
        .rejects.toHaveProperty("message", resourceResult("invalid"));
    }

    await expect(createResource(form({ ...fields, name: resource.name })))
      .rejects.toHaveProperty("message", resourceResult("name-taken"));
    await expect(createResource(form({ ...fields, name: ` ${details.name} `, description: ` ${details.description} ` })))
      .rejects.toHaveProperty("message", resourceResult("created"));
    await expect(testPrisma.resource.findUnique({
      where: { coordinationId_name: { coordinationId: coordination.id, name: details.name } },
    })).resolves.toMatchObject({ ...details, operationalStatus: "IN_MAINTENANCE" });

    await testPrisma.coordination.update({ where: { id: coordination.id }, data: { isActive: false } });
    await expect(createResource(form({ ...fields, name: "Segunda sala" })))
      .rejects.toHaveProperty("message", resourceResult("unavailable"));
  });

  test("edita dados e condição operacional preservando a identidade do recurso", async () => {
    const { coordination, managerId, resource } = await createBookingFixture();
    const duplicate = await testPrisma.resource.create({ data: { ...details, coordinationId: coordination.id } });
    await signInAs(managerId);

    const fields = { resourceId: resource.id, ...details };
    for (const overrides of [
      { resourceId: "" }, { name: "s" }, { name: "s".repeat(101) },
      { description: "x" }, { description: "s".repeat(1001) },
    ]) {
      await expect(updateResourceDetails(form({ ...fields, ...overrides })))
        .rejects.toHaveProperty("message", resourceResult("invalid"));
    }
    await expect(updateResourceDetails(form({ ...fields, name: duplicate.name })))
      .rejects.toHaveProperty("message", resourceResult("name-taken"));
    await expect(updateResourceStatus(form({ operationalStatus: "BROKEN" })))
      .rejects.toHaveProperty("message", resourceResult("invalid"));
    await expect(updateResourceStatus(form({ resourceId: resource.id, operationalStatus: "INVALID" })))
      .rejects.toHaveProperty("message", resourceResult("invalid"));

    const name = "Laboratório renomeado";
    await expect(updateResourceDetails(form({ ...fields, name })))
      .rejects.toHaveProperty("message", resourceResult("details-updated"));
    await expect(updateResourceStatus(form({ resourceId: resource.id, operationalStatus: "BROKEN" })))
      .rejects.toHaveProperty("message", resourceResult("status-updated"));
    await expect(testPrisma.resource.findUnique({ where: { id: resource.id } }))
      .resolves.toMatchObject({ name, description: details.description, operationalStatus: "BROKEN" });
  });

  test("só exclui recursos sem histórico de reservas", async () => {
    const { coordination, managerId, requesterId, resource } = await createBookingFixture();
    const empty = await testPrisma.resource.create({ data: { ...details, coordinationId: coordination.id } });
    await testPrisma.booking.create({
      data: { resourceId: resource.id, userId: requesterId, status: "REJECTED", ...futureBookingPeriod() },
    });
    await signInAs(managerId);

    await expect(deleteResource(form())).rejects.toHaveProperty("message", resourceResult("invalid"));
    await expect(deleteResource(form({ resourceId: resource.id })))
      .rejects.toHaveProperty("message", resourceResult("resource-has-bookings"));
    await expect(testPrisma.resource.findUnique({ where: { id: resource.id } })).resolves.toMatchObject({ id: resource.id });

    await expect(deleteResource(form({ resourceId: empty.id })))
      .rejects.toHaveProperty("message", resourceResult("resource-deleted"));
    await expect(testPrisma.resource.findUnique({ where: { id: empty.id } })).resolves.toBeNull();
  });
});
