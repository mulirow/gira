import { Writable } from "node:stream";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSessionFactory } from "../support/auth.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";
import { createBooking, createBookingWithDays, createCoordination, createResource, createUser, futurePeriod } from "../support/factories.js";
import { buildTestApp, testEnv } from "./helpers.js";

const prisma = getTestPrisma();
const base = "/api/bookings";
const hour = 60 * 60 * 1000;

beforeEach(() => resetDatabase(prisma));
// No transition or race may leave a slot with a status different from its booking.
afterEach(async () => {
  const [row] = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) AS count FROM "BookingSlot" s JOIN "Booking" b ON b.id = s."bookingId" WHERE s.status <> b.status`;
  expect(row?.count).toBe(0n);
});
afterAll(disconnectTestPrisma);

type App = ReturnType<typeof buildTestApp>;

async function clientFor(userId: string, app: App = buildTestApp()) {
  const session = await (await createSessionFactory(prisma)).login({ userId });
  const cookie = session.headers.get("cookie") ?? "";
  return {
    call: (method: "GET" | "POST", url: string, payload?: object) =>
      app.inject({ method, url, payload, headers: { cookie, ...(method === "GET" ? {} : { origin: testEnv.FRONTEND_URL }) } }),
  };
}

// A coordination with a manager and one resource, another coordination and manager, and a requester.
async function scenario() {
  const requester = await createUser(prisma, { name: "Solicitante Secreto", email: "secreto@ufpe.br" });
  const manager = await createUser(prisma);
  const otherManager = await createUser(prisma);
  const admin = await createUser(prisma, { isAdmin: true });
  const coordination = await createCoordination(prisma, { name: "Coordenação A", managerIds: [manager.id] });
  const otherCoordination = await createCoordination(prisma, { name: "Coordenação B", managerIds: [otherManager.id] });
  const resource = await createResource(prisma, coordination.id, { name: "Sala 12" });
  const otherResource = await createResource(prisma, otherCoordination.id);
  return { requester, manager, otherManager, admin, coordination, otherCoordination, resource, otherResource };
}

const iso = (day: { startsAt: Date; endsAt: Date }) => ({ startsAt: day.startsAt.toISOString(), endsAt: day.endsAt.toISOString() });
const body = (resourceId: string, startsAt: Date, endsAt: Date) => ({ resourceId, days: [iso({ startsAt, endsAt })] });
const status = (id: string) => prisma.booking.findUniqueOrThrow({ where: { id } });

describe("POST /api/bookings", () => {
  it("creates a PENDING booking for the session user, refuses overlap and accepts consecutive times", async () => {
    const { requester, resource } = await scenario();
    const { call } = await clientFor(requester.id);
    const { startsAt, endsAt } = futurePeriod();

    const created = await call("POST", base, body(resource.id, startsAt, endsAt));
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ resourceId: resource.id, status: "PENDING", rejectionReason: null, startsAt: startsAt.toISOString() });
    expect(created.json()).not.toHaveProperty("userId");
    expect(await status(created.json().id)).toMatchObject({ userId: requester.id, startsAt, endsAt });

    const same = await call("POST", base, body(resource.id, startsAt, endsAt));
    expect(same.statusCode).toBe(409);
    expect(same.json().code).toBe("BOOKING_CONFLICT");
    const partial = await call("POST", base, body(resource.id, new Date(startsAt.getTime() + hour / 2), new Date(endsAt.getTime() + hour)));
    expect(partial.json().code).toBe("BOOKING_CONFLICT");

    const next = await call("POST", base, body(resource.id, endsAt, new Date(endsAt.getTime() + hour)));
    expect(next.statusCode).toBe(201);
    expect(await prisma.booking.count({ where: { resourceId: resource.id } })).toBe(2);
  });

  it("lets only one of two simultaneous overlapping requests win", async () => {
    const { requester, resource } = await scenario();
    const { call } = await clientFor(requester.id);
    const { startsAt, endsAt } = futurePeriod();
    const results = await Promise.all([1, 2, 3].map(() => call("POST", base, body(resource.id, startsAt, endsAt))));
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
    expect(await prisma.booking.count({ where: { resourceId: resource.id } })).toBe(1);
  });

  it("refuses invalid periods and unknown resources", async () => {
    const { requester, resource } = await scenario();
    const { call } = await clientFor(requester.id);
    const { startsAt, endsAt } = futurePeriod();
    const past = await call("POST", base, body(resource.id, new Date(Date.now() - hour), endsAt));
    expect([past.statusCode, past.json().code]).toEqual([400, "BOOKING_INVALID_PERIOD"]);
    const reversed = await call("POST", base, body(resource.id, endsAt, startsAt));
    expect(reversed.json().code).toBe("BOOKING_INVALID_PERIOD");
    const missing = await call("POST", base, body("inexistente", startsAt, endsAt));
    expect([missing.statusCode, missing.json().code]).toEqual([404, "RESOURCE_NOT_FOUND"]);
    expect(await prisma.booking.count()).toBe(0);
  });

  it.each(["IN_MAINTENANCE", "BROKEN"] as const)("refuses a %s resource", async (operationalStatus) => {
    const { requester, resource } = await scenario();
    await prisma.resource.update({ where: { id: resource.id }, data: { operationalStatus } });
    const { startsAt, endsAt } = futurePeriod();
    const res = await (await clientFor(requester.id)).call("POST", base, body(resource.id, startsAt, endsAt));
    expect([res.statusCode, res.json().code]).toEqual([409, "RESOURCE_UNAVAILABLE"]);
    expect(await prisma.booking.count()).toBe(0);
  });

  it("refuses a resource of an archived coordination", async () => {
    const { requester, resource, coordination } = await scenario();
    await prisma.coordination.update({ where: { id: coordination.id }, data: { isActive: false } });
    const { startsAt, endsAt } = futurePeriod();
    const res = await (await clientFor(requester.id)).call("POST", base, body(resource.id, startsAt, endsAt));
    expect([res.statusCode, res.json().code]).toEqual([409, "RESOURCE_UNAVAILABLE"]);
  });

  it.each([{ userId: "outro" }, { status: "APPROVED" }, { coordinationId: "c" }, { rejectionReason: "x" }])(
    "refuses the extra field %o and writes nothing",
    async (extra) => {
      const { requester, resource } = await scenario();
      const { startsAt, endsAt } = futurePeriod();
      const res = await (await clientFor(requester.id)).call("POST", base, { ...body(resource.id, startsAt, endsAt), ...extra });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe("VALIDATION_ERROR");
      expect(await prisma.booking.count()).toBe(0);
    },
  );
});

describe("cancel (requester)", () => {
  it("cancels an own future booking and answers 404 to anyone else", async () => {
    const { requester, otherManager, resource } = await scenario();
    const booking = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status: "APPROVED" });

    const denied = await (await clientFor(otherManager.id)).call("POST", `${base}/${booking.id}/cancel`);
    const missing = await (await clientFor(otherManager.id)).call("POST", `${base}/inexistente/cancel`);
    expect(denied.statusCode).toBe(404);
    expect(denied.json()).toEqual(missing.json());
    expect((await status(booking.id)).status).toBe("APPROVED");

    const res = await (await clientFor(requester.id)).call("POST", `${base}/${booking.id}/cancel`, {});
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: booking.id, status: "CANCELED" });
    expect((await status(booking.id)).status).toBe("CANCELED");
  });

  it("answers 409 for started, rejected and canceled bookings", async () => {
    const { requester, resource } = await scenario();
    const { call } = await clientFor(requester.id);
    const started = await createBooking(prisma, {
      resourceId: resource.id,
      userId: requester.id,
      status: "APPROVED",
      startsAt: new Date(Date.now() - hour),
      endsAt: new Date(Date.now() + hour),
    });
    const rejected = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status: "REJECTED" });
    const canceled = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status: "CANCELED" });
    for (const { id } of [started, rejected, canceled]) {
      const res = await call("POST", `${base}/${id}/cancel`);
      expect([res.statusCode, res.json().code]).toEqual([409, "BOOKING_NOT_CANCELABLE"]);
    }
  });

  it("refuses a body with fields", async () => {
    const { requester, resource } = await scenario();
    const booking = await createBooking(prisma, { resourceId: resource.id, userId: requester.id });
    const res = await (await clientFor(requester.id)).call("POST", `${base}/${booking.id}/cancel`, { status: "APPROVED" });
    expect(res.statusCode).toBe(400);
    expect((await status(booking.id)).status).toBe("PENDING");
  });
});

describe("approve, reject and manager-cancel", () => {
  it("lets only the owning manager approve; others get 403 and nothing changes", async () => {
    const { requester, manager, otherManager, admin, resource } = await scenario();
    const booking = await createBooking(prisma, { resourceId: resource.id, userId: requester.id });
    for (const user of [otherManager, admin, requester]) {
      const res = await (await clientFor(user.id)).call("POST", `${base}/${booking.id}/approve`);
      expect(res.statusCode).toBe(403);
    }
    expect((await status(booking.id)).status).toBe("PENDING");

    const { call } = await clientFor(manager.id);
    const approved = await call("POST", `${base}/${booking.id}/approve`);
    expect(approved.statusCode).toBe(200);
    expect(approved.json().status).toBe("APPROVED");
    const again = await call("POST", `${base}/${booking.id}/approve`);
    expect([again.statusCode, again.json().code]).toEqual([409, "BOOKING_NOT_PENDING"]);
  });

  it("gives 403 (not 409) to non-managers even for a rejected booking", async () => {
    const { requester, otherManager, resource } = await scenario();
    const booking = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status: "REJECTED" });
    const res = await (await clientFor(otherManager.id)).call("POST", `${base}/${booking.id}/approve`);
    expect(res.statusCode).toBe(403);
  });

  it("approves a PENDING booking whose time has passed", async () => {
    const { requester, manager, resource } = await scenario();
    const past = await createBooking(prisma, {
      resourceId: resource.id,
      userId: requester.id,
      startsAt: new Date(Date.now() - 3 * hour),
      endsAt: new Date(Date.now() - 2 * hour),
    });
    const res = await (await clientFor(manager.id)).call("POST", `${base}/${past.id}/approve`);
    expect(res.statusCode).toBe(200);
  });

  it("requires a trimmed reason (1-300) to reject and saves it", async () => {
    const { requester, manager, resource } = await scenario();
    const booking = await createBooking(prisma, { resourceId: resource.id, userId: requester.id });
    const { call } = await clientFor(manager.id);
    for (const payload of [{ reason: "   " }, { reason: "a".repeat(301) }, {}, { reason: "x", status: "APPROVED" }]) {
      expect((await call("POST", `${base}/${booking.id}/reject`, payload)).statusCode).toBe(400);
    }
    expect((await status(booking.id)).status).toBe("PENDING");

    const res = await call("POST", `${base}/${booking.id}/reject`, { reason: "  Sala reservada para aula.  " });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "REJECTED", rejectionReason: "Sala reservada para aula." });
    expect(await status(booking.id)).toMatchObject({ status: "REJECTED", rejectionReason: "Sala reservada para aula." });
  });

  it("manager-cancels a future booking of the coordination, not of another", async () => {
    const { requester, manager, otherManager, resource } = await scenario();
    const booking = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status: "APPROVED" });
    expect((await (await clientFor(otherManager.id)).call("POST", `${base}/${booking.id}/manager-cancel`)).statusCode).toBe(403);
    const res = await (await clientFor(manager.id)).call("POST", `${base}/${booking.id}/manager-cancel`);
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("CANCELED");
    const again = await (await clientFor(manager.id)).call("POST", `${base}/${booking.id}/manager-cancel`);
    expect([again.statusCode, again.json().code]).toEqual([409, "BOOKING_NOT_CANCELABLE"]);
  });

  it.each(["reject", "manager-cancel"] as const)("gives 403 to non-managers on %s and changes nothing", async (action) => {
    const { requester, otherManager, admin, resource } = await scenario();
    const payload = action === "reject" ? { reason: "Motivo" } : undefined;
    const pending = await createBooking(prisma, { resourceId: resource.id, userId: requester.id });
    const rejected = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status: "REJECTED" });
    const before = await prisma.booking.findMany({ orderBy: { id: "asc" } });
    for (const user of [otherManager, admin, requester]) {
      for (const booking of [pending, rejected]) {
        const res = await (await clientFor(user.id)).call("POST", `${base}/${booking.id}/${action}`, payload);
        expect(res.statusCode, `${action} by ${user.id} on ${booking.status}`).toBe(403);
      }
    }
    expect(await prisma.booking.findMany({ orderBy: { id: "asc" } })).toEqual(before);
  });

  it("lets exactly one win a race between approve and cancel, with a coherent final state", async () => {
    const { requester, manager, resource } = await scenario();
    const booking = await createBooking(prisma, { resourceId: resource.id, userId: requester.id });
    const [approve, cancel] = await Promise.all([
      (await clientFor(manager.id)).call("POST", `${base}/${booking.id}/approve`),
      (await clientFor(requester.id)).call("POST", `${base}/${booking.id}/cancel`),
    ]);
    const final = (await status(booking.id)).status;
    // approve-then-cancel is also coherent (both 200, CANCELED); cancel-then-approve must fail the approve.
    if (final === "APPROVED") expect([approve.statusCode, cancel.statusCode]).toEqual([200, 409]);
    else {
      expect(final).toBe("CANCELED");
      expect(cancel.statusCode).toBe(200);
      expect([200, 409]).toContain(approve.statusCode);
    }
  });
});

describe("GET /api/bookings/mine and /review", () => {
  it("lists only own bookings, ordered by start, without personal data of others", async () => {
    const { requester, manager, resource } = await scenario();
    await createBooking(prisma, { resourceId: resource.id, userId: manager.id });
    const late = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, ...futurePeriod(30) });
    const early = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, ...futurePeriod(5) });
    const res = await (await clientFor(requester.id)).call("GET", `${base}/mine`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.json().map((b: { id: string }) => b.id)).toEqual([early.id, late.id]);
    expect(res.json()[0].resource).toEqual({ id: resource.id, name: "Sala 12", coordinationName: "Coordenação A" });
    expect(res.json()[0]).not.toHaveProperty("userId");
  });

  it("shows the queue (with requester) only to the coordination's manager, PENDING first", async () => {
    const { requester, manager, otherManager, admin, resource, otherResource } = await scenario();
    const approved = await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status: "APPROVED" });
    const pending = await createBooking(prisma, { resourceId: resource.id, userId: requester.id });
    const pastPending = await createBooking(prisma, {
      resourceId: resource.id,
      userId: requester.id,
      startsAt: new Date(Date.now() - 3 * hour),
      endsAt: new Date(Date.now() - 2 * hour),
    });
    await createBooking(prisma, {
      resourceId: resource.id,
      userId: requester.id,
      status: "APPROVED",
      startsAt: new Date(Date.now() - 6 * hour),
      endsAt: new Date(Date.now() - 5 * hour),
    });
    await createBooking(prisma, { resourceId: resource.id, userId: requester.id, status: "REJECTED" });
    const foreign = await createBooking(prisma, { resourceId: otherResource.id, userId: requester.id });

    const res = await (await clientFor(manager.id)).call("GET", `${base}/review`);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    const ids = res.json().map((b: { id: string }) => b.id);
    expect(ids).toEqual([pending.id, pastPending.id, approved.id]);
    expect(ids).not.toContain(foreign.id);
    expect(res.json()[0].requester).toEqual({ id: requester.id, name: "Solicitante Secreto", email: "secreto@ufpe.br" });
    expect(res.json()[0].resource).toMatchObject({ id: resource.id, coordinationName: "Coordenação A" });

    const other = await (await clientFor(otherManager.id)).call("GET", `${base}/review`);
    expect(other.json().map((b: { id: string }) => b.id)).toEqual([foreign.id]);
    expect((await (await clientFor(admin.id)).call("GET", `${base}/review`)).json()).toEqual([]);
    expect((await (await clientFor(requester.id)).call("GET", `${base}/review`)).json()).toEqual([]);
  });
});

describe("protection", () => {
  it("answers 401 to anonymous requests, even with invalid input", async () => {
    const app = buildTestApp();
    const calls: [string, string, object | undefined][] = [
      ["POST", base, { lixo: 1 }],
      ["GET", `${base}/mine`, undefined],
      ["GET", `${base}/review`, undefined],
      ["POST", `${base}/x/cancel`, { lixo: 1 }],
      ["POST", `${base}/x/approve`, { lixo: 1 }],
      ["POST", `${base}/x/reject`, {}],
      ["POST", `${base}/x/manager-cancel`, { lixo: 1 }],
    ];
    for (const [method, url, payload] of calls) {
      const res = await app.inject({ method: method as "GET" | "POST", url, payload, headers: { origin: testEnv.FRONTEND_URL } });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it.each([[undefined], ["https://outro.ufpe.br"], ["null"]])("refuses writes with Origin %s (403) without writing", async (origin) => {
    const { requester, manager, resource } = await scenario();
    const booking = await createBooking(prisma, { resourceId: resource.id, userId: requester.id });
    const app = buildTestApp();
    const user = await (await createSessionFactory(prisma)).login({ userId: manager.id });
    const headers = { cookie: user.headers.get("cookie") ?? "", ...(origin ? { origin } : {}) };
    const { startsAt, endsAt } = futurePeriod(40);
    const create = await app.inject({ method: "POST", url: base, headers, payload: body(resource.id, startsAt, endsAt) });
    const approve = await app.inject({ method: "POST", url: `${base}/${booking.id}/approve`, headers });
    expect([create.statusCode, approve.statusCode]).toEqual([403, 403]);
    expect(await prisma.booking.count()).toBe(1);
    expect((await status(booking.id)).status).toBe("PENDING");
  });

  it("answers 415 to a non-JSON body", async () => {
    const { manager } = await scenario();
    const user = await (await createSessionFactory(prisma)).login({ userId: manager.id });
    const res = await buildTestApp().inject({
      method: "POST",
      url: base,
      headers: { cookie: user.headers.get("cookie") ?? "", origin: testEnv.FRONTEND_URL, "content-type": "text/plain" },
      payload: "x",
    });
    expect(res.statusCode).toBe(415);
  });
});

describe("audit logs", () => {
  it("logs events with ids only, and authz.denied with the booking id", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildTestApp({ logStream, env: { ...testEnv, LOG_LEVEL: "info" } });
    const { requester, manager, otherManager, resource } = await scenario();
    const { startsAt, endsAt } = futurePeriod();
    const created = (await (await clientFor(requester.id, app)).call("POST", base, body(resource.id, startsAt, endsAt))).json();
    await (await clientFor(otherManager.id, app)).call("POST", `${base}/${created.id}/approve`);
    await (await clientFor(manager.id, app)).call("POST", `${base}/${created.id}/reject`, { reason: "Motivo confidencial" });

    const logs = lines.flatMap((line) => line.split("\n").filter(Boolean)).map((line) => JSON.parse(line));
    const events = (name: string) => logs.filter((log) => log.event === name);
    expect(events("booking.requested")).toMatchObject([
      { bookingId: created.id, resourceId: resource.id, by: "requester", userId: requester.id, daysCount: 1 },
    ]);
    expect(events("booking.requested")[0]).not.toHaveProperty("days");
    expect(events("booking.rejected")).toMatchObject([{ bookingId: created.id, by: "manager", userId: manager.id }]);
    expect(events("authz.denied")).toMatchObject([{ bookingId: created.id }]);
    const text = lines.join("");
    expect(text).not.toContain("Motivo confidencial");
    expect(text).not.toContain("secreto@ufpe.br");
    expect(text).not.toContain("Solicitante Secreto");
  });
});

// Days are local days of Recife (UTC-3): local midnight of day `offset` is 03:00 UTC.
function recifeDays() {
  const now = new Date();
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 10, 3);
  const at = (dayOffset: number, hour: number) => new Date(midnight + (dayOffset * 24 + hour) * hour_ms);
  const day = (dayOffset: number, from = 8, to = 10) => ({ startsAt: at(dayOffset, from), endsAt: at(dayOffset, to) });
  const monthOf = (date: Date) => date.toISOString().slice(0, 7);
  const key = (dayOffset: number) => at(dayOffset, 12).toISOString().slice(0, 10);
  return { at, day, monthOf, key };
}
const hour_ms = 60 * 60 * 1000;

describe("requests with several days", () => {
  it("accepts Monday 22:00-24:00 plus Tuesday 00:00-01:00, with 2 slots and 2 agenda items", async () => {
    const { requester, resource } = await scenario();
    const { at, monthOf } = recifeDays();
    const days = [
      { startsAt: at(0, 22), endsAt: at(0, 24) },
      { startsAt: at(1, 0), endsAt: at(1, 1) },
    ];
    const { call } = await clientFor(requester.id);
    const res = await call("POST", base, { resourceId: resource.id, days: days.map(iso) });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: "PENDING", startsAt: days[0]!.startsAt.toISOString(), endsAt: days[1]!.endsAt.toISOString(), days: days.map(iso) });
    expect(await prisma.bookingSlot.count({ where: { bookingId: res.json().id, status: "PENDING" } })).toBe(2);

    const agenda = await call("GET", `/api/resources/${resource.id}/bookings?month=${monthOf(days[0]!.startsAt)}`);
    expect(agenda.json()).toEqual(days.map((day) => ({ ...iso(day), status: "PENDING" })));
  });

  it("answers a one-day request with days of one item", async () => {
    const { requester, resource } = await scenario();
    const { startsAt, endsAt } = futurePeriod();
    const res = await (await clientFor(requester.id)).call("POST", base, body(resource.id, startsAt, endsAt));
    expect(res.statusCode).toBe(201);
    expect(res.json().days).toEqual([iso({ startsAt, endsAt })]);
  });

  it.each([
    ["days that are not consecutive", (r: ReturnType<typeof recifeDays>) => [r.day(0), r.day(2)], 1],
    ["a day that ends after its own day", (r: ReturnType<typeof recifeDays>) => [{ startsAt: r.at(0, 22), endsAt: r.at(1, 1) }], 0],
    ["a day with end before start", (r: ReturnType<typeof recifeDays>) => [r.day(0, 10, 8)], 0],
    ["a day with end equal to start", (r: ReturnType<typeof recifeDays>) => [r.day(0, 10, 10)], 0],
    ["a first start in the past", () => [{ startsAt: new Date(Date.now() - hour_ms), endsAt: new Date(Date.now() + hour_ms) }], 0],
    ["days out of order", (r: ReturnType<typeof recifeDays>) => [r.day(1), r.day(0)], 1],
  ] as const)("refuses %s with 400 and the day index", async (_name, build, dayIndex) => {
    const { requester, resource } = await scenario();
    const res = await (await clientFor(requester.id)).call("POST", base, { resourceId: resource.id, days: build(recifeDays()).map(iso) });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "BOOKING_INVALID_PERIOD", details: { dayIndex } });
    expect(Object.keys(res.json().details)).toEqual(["dayIndex"]);
    expect(await prisma.booking.count()).toBe(0);
  });

  it("refuses 0 and 32 days and the old single-period body before touching the database", async () => {
    const { requester, resource } = await scenario();
    const { call } = await clientFor(requester.id);
    const r = recifeDays();
    const thirtyTwo = Array.from({ length: 32 }, (_, index) => iso(r.day(index)));
    for (const payload of [
      { resourceId: resource.id, days: [] },
      { resourceId: resource.id, days: thirtyTwo },
      { resourceId: resource.id, startsAt: r.at(0, 8).toISOString(), endsAt: r.at(0, 10).toISOString() },
      { resourceId: resource.id, days: [{ ...iso(r.day(0)), status: "APPROVED" }] },
      { resourceId: resource.id, days: [{ ...iso(r.day(0)), resourceId: "outra" }] },
      { resourceId: resource.id, days: [iso(r.day(0))], status: "APPROVED" },
    ]) {
      const res = await call("POST", base, payload);
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe("VALIDATION_ERROR");
    }
    expect(await prisma.booking.count()).toBe(0);
  });

  it("accepts 31 days", async () => {
    const { requester, resource } = await scenario();
    const r = recifeDays();
    const days = Array.from({ length: 31 }, (_, index) => iso(r.day(index)));
    const res = await (await clientFor(requester.id)).call("POST", base, { resourceId: resource.id, days });
    expect(res.statusCode).toBe(201);
    expect(await prisma.bookingSlot.count()).toBe(31);
  });

  it("judges the day by the instant, not by the offset the client wrote", async () => {
    const { requester, resource } = await scenario();
    const { call } = await clientFor(requester.id);
    // Same local day in Recife (11/03, 05:00-07:00) written with an offset of -12:00.
    const sameDay = await call("POST", base, {
      resourceId: resource.id,
      days: [{ startsAt: "2031-03-10T20:00:00-12:00", endsAt: "2031-03-10T22:00:00-12:00" }],
    });
    expect(sameDay.statusCode).toBe(201);
    // Looks like one day with +14:00, but in Recife it spans 09/03 17:00 to 10/03 06:00.
    const spanning = await call("POST", base, {
      resourceId: resource.id,
      days: [{ startsAt: "2031-03-10T10:00:00+14:00", endsAt: "2031-03-10T23:00:00+14:00" }],
    });
    expect(spanning.statusCode).toBe(400);
    expect(spanning.json().details).toEqual({ dayIndex: 0 });
  });

  it.each([0, 1, 2])("answers 409 with the conflicting day when day %i is taken, and creates nothing", async (taken) => {
    const { requester, manager, resource } = await scenario();
    const r = recifeDays();
    await createBooking(prisma, { resourceId: resource.id, userId: manager.id, ...r.day(taken, 9, 11) });
    const before = { bookings: await prisma.booking.count(), slots: await prisma.bookingSlot.count() };

    const res = await (await clientFor(requester.id)).call("POST", base, { resourceId: resource.id, days: [r.day(0), r.day(1), r.day(2)].map(iso) });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: "BOOKING_CONFLICT", message: expect.any(String), details: { day: r.key(taken) } });
    expect({ bookings: await prisma.booking.count(), slots: await prisma.bookingSlot.count() }).toEqual(before);
  });

  it("lets exactly one of two simultaneous requests with a shared day win, with no orphan rows", async () => {
    const { requester, manager, resource } = await scenario();
    const r = recifeDays();
    const results = await Promise.all([
      (await clientFor(requester.id)).call("POST", base, { resourceId: resource.id, days: [r.day(0), r.day(1)].map(iso) }),
      (await clientFor(manager.id)).call("POST", base, { resourceId: resource.id, days: [r.day(1), r.day(2)].map(iso) }),
    ]);
    expect(results.map((res) => res.statusCode).sort()).toEqual([201, 409]);
    expect(results.find((res) => res.statusCode === 409)?.json().code).toBe("BOOKING_CONFLICT");
    expect(await prisma.booking.count()).toBe(1);
    expect(await prisma.bookingSlot.count()).toBe(2);
  });

  it("approves, rejects and cancels the whole request, freeing the days again", async () => {
    const { requester, manager, resource } = await scenario();
    const r = recifeDays();
    const days = [r.day(0), r.day(1)];
    const create = async () => (await (await clientFor(requester.id)).call("POST", base, { resourceId: resource.id, days: days.map(iso) }));
    const slotStatuses = async (id: string) => (await prisma.bookingSlot.findMany({ where: { bookingId: id } })).map((slot) => slot.status);
    const manage = await clientFor(manager.id);

    const first = (await create()).json();
    expect((await manage.call("POST", `${base}/${first.id}/approve`)).statusCode).toBe(200);
    expect(await slotStatuses(first.id)).toEqual(["APPROVED", "APPROVED"]);
    expect((await create()).statusCode).toBe(409);

    expect((await (await clientFor(requester.id)).call("POST", `${base}/${first.id}/cancel`)).statusCode).toBe(200);
    expect(await slotStatuses(first.id)).toEqual(["CANCELED", "CANCELED"]);

    const second = (await create()).json();
    expect(second.id).not.toBe(first.id);
    expect((await manage.call("POST", `${base}/${second.id}/reject`, { reason: "Sem sala" })).statusCode).toBe(200);
    expect(await slotStatuses(second.id)).toEqual(["REJECTED", "REJECTED"]);

    const third = (await create()).json();
    expect((await manage.call("POST", `${base}/${third.id}/manager-cancel`)).statusCode).toBe(200);
    expect(await slotStatuses(third.id)).toEqual(["CANCELED", "CANCELED"]);
  });

  it("cannot cancel once the first day has started, even with later days ahead", async () => {
    const { requester, resource } = await scenario();
    const r = recifeDays();
    const started = await createBookingWithDays(prisma, {
      resourceId: resource.id,
      userId: requester.id,
      status: "APPROVED",
      days: [{ startsAt: new Date(Date.now() - hour_ms), endsAt: new Date(Date.now() + hour_ms) }, r.day(5)],
    });
    const res = await (await clientFor(requester.id)).call("POST", `${base}/${started.id}/cancel`);
    expect([res.statusCode, res.json().code]).toEqual([409, "BOOKING_NOT_CANCELABLE"]);
  });

  it("returns the days in mine and review, without slot ids", async () => {
    const { requester, manager, resource } = await scenario();
    const r = recifeDays();
    const days = [r.day(0), r.day(1)];
    await createBookingWithDays(prisma, { resourceId: resource.id, userId: requester.id, days });
    const mine = (await (await clientFor(requester.id)).call("GET", `${base}/mine`)).json();
    const review = (await (await clientFor(manager.id)).call("GET", `${base}/review`)).json();
    for (const list of [mine, review]) {
      expect(list[0].days).toEqual(days.map(iso));
      expect(list[0].startsAt).toBe(days[0]!.startsAt.toISOString());
      expect(list[0].endsAt).toBe(days[1]!.endsAt.toISOString());
      expect(JSON.stringify(list)).not.toMatch(/"slots?"|bookingId/);
    }
  });

  it("a booking with two days appears once per day in the agenda, without ids", async () => {
    const { requester, resource } = await scenario();
    const r = recifeDays();
    await createBookingWithDays(prisma, { resourceId: resource.id, userId: requester.id, days: [r.day(0), r.day(1)] });
    const agenda = await (await clientFor(requester.id)).call("GET", `/api/resources/${resource.id}/bookings?month=${r.monthOf(r.at(0, 8))}`);
    expect(agenda.json()).toHaveLength(2);
    for (const item of agenda.json()) expect(Object.keys(item).sort()).toEqual(["endsAt", "startsAt", "status"]);
  });
});
