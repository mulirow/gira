import { describe, expect, it, vi } from "vitest";
import type { BookingActionTarget, BookingStore, BookingView } from "../../src/domain/booking.js";
import * as service from "../../src/services/booking-service.js";

const now = new Date("2030-01-01T12:00:00Z");
const hour = 60 * 60 * 1000;
const requester = { userId: "user-1", isAdmin: false };
const manager = { userId: "manager-1", isAdmin: false };
const otherManager = { userId: "manager-2", isAdmin: false };
const admin = { userId: "admin-1", isAdmin: true };
const managed: Record<string, string[]> = { "manager-1": ["c1"], "manager-2": ["c2"] };

const view: BookingView = {
  id: "b1",
  resourceId: "r1",
  startsAt: new Date(now.getTime() + 24 * hour),
  endsAt: new Date(now.getTime() + 25 * hour),
  status: "PENDING",
  rejectionReason: null,
  createdAt: now,
  days: [{ startsAt: new Date(now.getTime() + 24 * hour), endsAt: new Date(now.getTime() + 25 * hour) }],
};
const target: BookingActionTarget = {
  status: "PENDING",
  startsAt: view.startsAt,
  userId: "user-1",
  coordinationId: "c1",
};

function fakeDeps(overrides: Partial<BookingStore> = {}, found: Partial<BookingActionTarget> | null = {}) {
  const bookings = {
    create: vi.fn(async () => ({ ok: true, value: view }) as const),
    findForAction: vi.fn(async () => (found ? { ...target, ...found } : null)),
    transition: vi.fn(async () => ({ ok: true, value: view }) as const),
    listByRequester: vi.fn(async () => []),
    listReviewQueue: vi.fn(async () => []),
    monthAvailability: vi.fn(async () => []),
    ...overrides,
  } as unknown as BookingStore;
  const users = { managedCoordinationIds: vi.fn(async (id: string) => managed[id] ?? []) };
  return { bookings, users, now: () => now };
}

const period = { resourceId: "r1", days: [{ startsAt: view.startsAt, endsAt: view.endsAt }] };

describe("requestBooking", () => {
  it("creates with the userId of the actor", async () => {
    const deps = fakeDeps();
    await expect(service.requestBooking(deps, requester, period)).resolves.toBe(view);
    expect(deps.bookings.create).toHaveBeenCalledWith({ ...period, userId: "user-1" });
  });

  const day = (hoursAhead: number, length = 1) => ({
    startsAt: new Date(now.getTime() + hoursAhead * hour),
    endsAt: new Date(now.getTime() + (hoursAhead + length) * hour),
  });

  it.each([
    ["a first start in the past", [day(-1)], 0],
    ["a first start exactly now", [day(0)], 0],
    ["an end at the start", [day(24, 0)], 0],
    ["an end before the start", [day(24, -1)], 0],
    ["days that skip a day", [day(24), day(72)], 1],
    ["a day that crosses its own day", [day(24, 20)], 0],
    ["no days", [], 0],
  ])("refuses %s with the day index, without touching the store", async (_name, days, dayIndex) => {
    const deps = fakeDeps();
    const error = await service.requestBooking(deps, requester, { resourceId: "r1", days }).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "BOOKING_INVALID_PERIOD", statusCode: 400, details: { dayIndex } });
    expect(deps.bookings.create).not.toHaveBeenCalled();
  });

  it("passes the validated days of several consecutive days to the store", async () => {
    const deps = fakeDeps();
    const days = [day(24), day(48)];
    await service.requestBooking(deps, requester, { resourceId: "r1", days });
    expect(deps.bookings.create).toHaveBeenCalledWith({ resourceId: "r1", days, userId: "user-1" });
  });

  it.each([
    ["RESOURCE_NOT_FOUND", "RESOURCE_NOT_FOUND", 404],
    ["RESOURCE_UNAVAILABLE", "RESOURCE_UNAVAILABLE", 409],
  ] as const)("maps %s to %s", async (reason, code, statusCode) => {
    const deps = fakeDeps({ create: vi.fn(async () => ({ ok: false, reason }) as const) });
    await expect(service.requestBooking(deps, requester, period)).rejects.toMatchObject({ code, statusCode });
  });

  it("maps a conflict to BOOKING_CONFLICT with only the local day", async () => {
    const deps = fakeDeps({ create: vi.fn(async () => ({ ok: false, reason: "CONFLICT", day: "2030-01-02" }) as const) });
    const error = await service.requestBooking(deps, requester, period).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "BOOKING_CONFLICT", statusCode: 409, details: { day: "2030-01-02" } });
    expect(Object.keys((error as { details: object }).details)).toEqual(["day"]);
  });
});

describe("cancelOwnBooking", () => {
  it("cancels a future own booking, guarding status, time and owner in the transition", async () => {
    const deps = fakeDeps({}, { status: "APPROVED" });
    await service.cancelOwnBooking(deps, requester, "b1");
    expect(deps.bookings.transition).toHaveBeenCalledWith("b1", {
      from: ["PENDING", "APPROVED"],
      to: "CANCELED",
      startsAfter: now,
      userId: "user-1",
    });
  });

  it.each([
    ["missing", null, requester],
    ["of another user", {}, { userId: "other", isAdmin: false }],
    ["of another user (even a manager of it)", {}, manager],
  ])("answers 404 for a booking %s", async (_name, found, actor) => {
    const deps = fakeDeps({}, found);
    await expect(service.cancelOwnBooking(deps, actor, "b1")).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND", statusCode: 404 });
    expect(deps.bookings.transition).not.toHaveBeenCalled();
  });

  it.each([
    ["already started", { startsAt: new Date(now.getTime() - hour) }],
    ["starting exactly now", { startsAt: now }],
    ["rejected", { status: "REJECTED" as const }],
    ["canceled", { status: "CANCELED" as const }],
  ])("answers 409 for a booking %s", async (_name, found) => {
    const deps = fakeDeps({}, found);
    await expect(service.cancelOwnBooking(deps, requester, "b1")).rejects.toMatchObject({
      code: "BOOKING_NOT_CANCELABLE",
      statusCode: 409,
    });
    expect(deps.bookings.transition).not.toHaveBeenCalled();
  });

  it("answers 409 when the transition loses the race", async () => {
    const deps = fakeDeps({ transition: vi.fn(async () => ({ ok: false, reason: "STATE_CHANGED" }) as const) });
    await expect(service.cancelOwnBooking(deps, requester, "b1")).rejects.toMatchObject({ code: "BOOKING_NOT_CANCELABLE" });
  });
});

describe("manager actions", () => {
  const actions: [string, (d: ReturnType<typeof fakeDeps>, a: typeof manager) => Promise<unknown>][] = [
    ["approve", (d, a) => service.approveBooking(d, a, "b1")],
    ["reject", (d, a) => service.rejectBooking(d, a, { bookingId: "b1", reason: "Sem sala" })],
    ["manager-cancel", (d, a) => service.managerCancelBooking(d, a, "b1")],
  ];

  describe.each(actions)("%s", (_name, act) => {
    it.each([
      ["another coordination's manager", otherManager],
      ["an admin without link", admin],
      ["the requester", requester],
    ])("denies %s with 403, even for a booking that is no longer actionable", async (_who, actor) => {
      const deps = fakeDeps({}, { status: "REJECTED", startsAt: new Date(now.getTime() - hour) });
      await expect(act(deps, actor)).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });
      expect(deps.bookings.transition).not.toHaveBeenCalled();
    });

    it("answers 404 for a missing booking", async () => {
      await expect(act(fakeDeps({}, null), manager)).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND", statusCode: 404 });
    });
  });

  it("approves a pending booking, even one whose time has passed", async () => {
    const deps = fakeDeps({}, { startsAt: new Date(now.getTime() - hour) });
    await service.approveBooking(deps, manager, "b1");
    expect(deps.bookings.transition).toHaveBeenCalledWith("b1", { from: ["PENDING"], to: "APPROVED" });
  });

  it("rejects a pending booking saving the reason", async () => {
    const deps = fakeDeps();
    await service.rejectBooking(deps, manager, { bookingId: "b1", reason: "Sem sala" });
    expect(deps.bookings.transition).toHaveBeenCalledWith("b1", { from: ["PENDING"], to: "REJECTED", rejectionReason: "Sem sala" });
  });

  it.each(["APPROVED", "REJECTED", "CANCELED"] as const)("refuses approve and reject of a %s booking with 409", async (status) => {
    const deps = fakeDeps({}, { status });
    await expect(service.approveBooking(deps, manager, "b1")).rejects.toMatchObject({ code: "BOOKING_NOT_PENDING", statusCode: 409 });
    await expect(service.rejectBooking(deps, manager, { bookingId: "b1", reason: "x" })).rejects.toMatchObject({
      code: "BOOKING_NOT_PENDING",
    });
  });

  it("answers BOOKING_NOT_PENDING when approve loses the race", async () => {
    const deps = fakeDeps({ transition: vi.fn(async () => ({ ok: false, reason: "STATE_CHANGED" }) as const) });
    await expect(service.approveBooking(deps, manager, "b1")).rejects.toMatchObject({ code: "BOOKING_NOT_PENDING", statusCode: 409 });
  });

  it("manager-cancels a future pending or approved booking without the owner restriction", async () => {
    const deps = fakeDeps({}, { status: "APPROVED" });
    await service.managerCancelBooking(deps, manager, "b1");
    expect(deps.bookings.transition).toHaveBeenCalledWith("b1", { from: ["PENDING", "APPROVED"], to: "CANCELED", startsAfter: now });
  });

  it.each([
    { startsAt: new Date(now.getTime() - hour) },
    { status: "REJECTED" as const },
    { status: "CANCELED" as const },
  ])("refuses manager-cancel with 409 for %o", async (found) => {
    await expect(service.managerCancelBooking(fakeDeps({}, found), manager, "b1")).rejects.toMatchObject({
      code: "BOOKING_NOT_CANCELABLE",
      statusCode: 409,
    });
  });
});

describe("listings", () => {
  it("lists the review queue only for the coordinations the actor manages", async () => {
    const deps = fakeDeps();
    await service.listReviewQueue(deps, manager);
    expect(deps.bookings.listReviewQueue).toHaveBeenCalledWith(["c1"], now);
    await service.listReviewQueue(deps, admin);
    expect(deps.bookings.listReviewQueue).toHaveBeenLastCalledWith([], now);
  });

  it("lists only the actor's own bookings", async () => {
    const deps = fakeDeps();
    await service.listMyBookings(deps, requester);
    expect(deps.bookings.listByRequester).toHaveBeenCalledWith("user-1");
  });

  it("asks the month window of one day around the month, in UTC", async () => {
    const deps = fakeDeps();
    await service.monthAvailability(deps, { resourceId: "r1", month: "2031-01" });
    expect(deps.bookings.monthAvailability).toHaveBeenCalledWith(
      "r1",
      new Date("2030-12-31T00:00:00Z"),
      new Date("2031-02-02T00:00:00Z"),
    );
    await service.monthAvailability(deps, { resourceId: "r1", month: "2031-12" });
    expect(deps.bookings.monthAvailability).toHaveBeenLastCalledWith(
      "r1",
      new Date("2031-11-30T00:00:00Z"),
      new Date("2032-01-02T00:00:00Z"),
    );
  });

  it("keeps years 0000-0099 as written (no 1900 mapping)", async () => {
    const deps = fakeDeps();
    await service.monthAvailability(deps, { resourceId: "r1", month: "0050-03" });
    const [, from, to] = vi.mocked(deps.bookings.monthAvailability).mock.calls[0]!;
    expect([from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()]).toEqual([50, 1, 28]);
    expect([to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()]).toEqual([50, 3, 2]);
  });

  it("answers 404 when the resource is hidden", async () => {
    const deps = fakeDeps({ monthAvailability: vi.fn(async () => null) });
    await expect(service.monthAvailability(deps, { resourceId: "r1", month: "2031-01" })).rejects.toMatchObject({
      code: "RESOURCE_NOT_FOUND",
      statusCode: 404,
    });
  });
});
