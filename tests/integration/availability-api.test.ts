import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { headers } from "next/headers";
import { GET } from "@/app/api/resources/[resourceId]/bookings/route";
import { prisma } from "@/lib/prisma";
import { bookingSessions, createBookingFixture, testPrisma } from "../support/booking-fixture";

vi.mock("next/headers", () => ({ headers: vi.fn() }));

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

function getAvailability(resourceId: string, month?: string) {
  const url = new URL(`http://localhost/api/resources/${resourceId}/bookings`);
  if (month !== undefined) url.searchParams.set("month", month);
  return GET(new Request(url), { params: Promise.resolve({ resourceId }) });
}

test("exige sessão para consultar a agenda", async () => {
  const response = await getAvailability("sala", "2031-01");
  expect(response.status).toBe(401);
  await expect(response.json()).resolves.toEqual({ error: "Não autenticado." });
});

test("recusa mês ausente ou fora do formato esperado", async () => {
  const { requesterId, resource } = await createBookingFixture();
  await signInAs(requesterId);

  for (const month of [undefined, "2031-1", "2031-00", "2031-13"]) {
    const response = await getAvailability(resource.id, month);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Mês inválido." });
  }
});

test("oculta agenda de sala inexistente, quebrada ou de coordenação arquivada", async () => {
  const { requesterId, resource, coordination } = await createBookingFixture();
  await signInAs(requesterId);

  const missing = await getAvailability("inexistente", "2031-01");
  expect(missing.status).toBe(404);
  await expect(missing.json()).resolves.toEqual({ error: "Recurso indisponível." });

  await testPrisma.resource.update({ where: { id: resource.id }, data: { operationalStatus: "BROKEN" } });
  expect((await getAvailability(resource.id, "2031-01")).status).toBe(404);

  await testPrisma.resource.update({ where: { id: resource.id }, data: { operationalStatus: "AVAILABLE" } });
  await testPrisma.coordination.update({ where: { id: coordination.id }, data: { isActive: false } });
  expect((await getAvailability(resource.id, "2031-01")).status).toBe(404);
});

test("retorna horários pendentes e aprovados em ordem, sem dados de solicitantes", async () => {
  const { requesterId, resource } = await createBookingFixture();
  const other = await createBookingFixture();
  await signInAs(requesterId);

  const pending = {
    startsAt: "2030-12-31T23:30:00.000Z",
    endsAt: "2031-01-01T01:00:00.000Z",
    status: "PENDING" as const,
  };
  const approved = {
    startsAt: "2031-01-31T23:30:00.000Z",
    endsAt: "2031-02-01T01:00:00.000Z",
    status: "APPROVED" as const,
  };
  const date = { startsAt: "2031-01-15T13:00:00.000Z", endsAt: "2031-01-15T14:00:00.000Z" };

  await testPrisma.booking.createMany({
    data: [
      { userId: requesterId, resourceId: resource.id, ...approved },
      { userId: requesterId, resourceId: resource.id, ...pending },
      { userId: requesterId, resourceId: resource.id, ...date, status: "CANCELED" },
      { userId: requesterId, resourceId: resource.id, ...date, status: "REJECTED" },
      { userId: requesterId, resourceId: other.resource.id, ...date, status: "PENDING" },
      { userId: requesterId, resourceId: resource.id, status: "PENDING", startsAt: "2031-02-10T13:00:00.000Z", endsAt: "2031-02-10T14:00:00.000Z" },
    ],
  });

  const response = await getAvailability(resource.id, "2031-01");
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  await expect(response.json()).resolves.toEqual([pending, approved]);
});
