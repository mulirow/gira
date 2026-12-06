import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createSessionFactory } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { createBooking, createCoordination, createResource, createUser } from "../support/factories.js";
import { buildTestApp } from "./helpers.js";

const prisma = getTestPrisma();

beforeEach(() => resetDatabase(prisma));
afterAll(disconnectTestPrisma);

async function scenario() {
  const requester = await createUser(prisma);
  const coordination = await createCoordination(prisma);
  const resource = await createResource(prisma, coordination.id);
  const session = await (await createSessionFactory(prisma)).login({ userId: requester.id });
  const cookie = session.headers.get("cookie") ?? "";
  const app = buildTestApp();
  const get = (resourceId: string, month?: string, extra = "") =>
    app.inject({
      method: "GET",
      url: `/api/resources/${resourceId}/bookings${month === undefined ? "" : `?month=${month}`}${extra}`,
      headers: { cookie },
    });
  return { requester, coordination, resource, get, app };
}

describe("GET /api/resources/:resourceId/bookings", () => {
  it("answers 401 to anonymous requests, even with an invalid month", async () => {
    const { app, resource } = await scenario();
    const res = await app.inject({ method: "GET", url: `/api/resources/${resource.id}/bookings?month=lixo` });
    expect(res.statusCode).toBe(401);
  });

  it.each([undefined, "2031-1", "2031-00", "2031-13", "2031-01-01"])("refuses the month %s", async (month) => {
    const { resource, get } = await scenario();
    const res = await get(resource.id, month);
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("VALIDATION_ERROR");
  });

  it("refuses extra query fields", async () => {
    const { resource, get } = await scenario();
    expect((await get(resource.id, "2031-01", "&userId=x")).statusCode).toBe(400);
  });

  it("hides missing, broken and archived-coordination resources with the same 404", async () => {
    const { resource, coordination, get } = await scenario();
    const missing = await get("inexistente", "2031-01");
    expect(missing.statusCode).toBe(404);

    await prisma.resource.update({ where: { id: resource.id }, data: { operationalStatus: "BROKEN" } });
    const broken = await get(resource.id, "2031-01");
    await prisma.resource.update({ where: { id: resource.id }, data: { operationalStatus: "IN_MAINTENANCE" } });
    expect((await get(resource.id, "2031-01")).statusCode).toBe(404);
    await prisma.resource.update({ where: { id: resource.id }, data: { operationalStatus: "AVAILABLE" } });
    await prisma.coordination.update({ where: { id: coordination.id }, data: { isActive: false } });
    const archived = await get(resource.id, "2031-01");
    expect(broken.statusCode).toBe(404);
    expect(archived.statusCode).toBe(404);
    expect(broken.json()).toEqual(missing.json());
    expect(archived.json()).toEqual(missing.json());
  });

  it("returns pending and approved slots in order, with the +-1 day window and no personal data", async () => {
    const { requester, resource, get } = await scenario();
    const other = await createResource(prisma, resource.coordinationId);
    const pending = { startsAt: "2030-12-31T23:30:00.000Z", endsAt: "2031-01-01T01:00:00.000Z", status: "PENDING" as const };
    const approved = { startsAt: "2031-01-31T23:30:00.000Z", endsAt: "2031-02-01T01:00:00.000Z", status: "APPROVED" as const };
    const date = { startsAt: "2031-01-15T13:00:00.000Z", endsAt: "2031-01-15T14:00:00.000Z" };
    const edge = { startsAt: "2031-02-02T00:00:00.000Z", endsAt: "2031-02-02T01:00:00.000Z", status: "PENDING" as const };
    const beyond = { startsAt: "2031-02-10T13:00:00.000Z", endsAt: "2031-02-10T14:00:00.000Z", status: "PENDING" as const };
    const before = { startsAt: "2030-12-30T22:00:00.000Z", endsAt: "2030-12-30T23:00:00.000Z", status: "PENDING" as const };
    const userId = requester.id;
    const rows = [
      { resourceId: resource.id, ...approved },
      { resourceId: resource.id, ...pending },
      { resourceId: resource.id, ...date, status: "CANCELED" as const },
      { resourceId: resource.id, ...date, status: "REJECTED" as const },
      { resourceId: other.id, ...date, status: "PENDING" as const },
      { resourceId: resource.id, ...edge },
      { resourceId: resource.id, ...beyond },
      { resourceId: resource.id, ...before },
    ];
    for (const row of rows) {
      await createBooking(prisma, { ...row, userId, startsAt: new Date(row.startsAt), endsAt: new Date(row.endsAt) });
    }

    const res = await get(resource.id, "2031-01");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.json()).toEqual([pending, approved]);
  });

  it("includes a booking that starts in the previous day's window (month boundary)", async () => {
    const { requester, resource, get } = await scenario();
    const slot = { startsAt: "2031-01-31T10:00:00.000Z", endsAt: "2031-01-31T11:00:00.000Z", status: "APPROVED" as const };
    await createBooking(prisma, { userId: requester.id, resourceId: resource.id, status: slot.status, startsAt: new Date(slot.startsAt), endsAt: new Date(slot.endsAt) });
    expect((await get(resource.id, "2031-02")).json()).toEqual([slot]);
    expect((await get(resource.id, "2031-03")).json()).toEqual([]);
  });
});
