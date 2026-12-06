import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { isBookingOverlapViolation } from "../../src/repositories/prisma-errors.js";
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from "../support/database.js";

const prisma = getTestPrisma();

beforeEach(() => resetDatabase(prisma));
afterAll(disconnectTestPrisma);

async function createResource() {
  const coordination = await prisma.coordination.create({ data: { name: `Coordenação ${randomUUID()}` } });
  return prisma.resource.create({ data: { name: "Sala 1", description: "Sala", coordinationId: coordination.id } });
}

async function createUser() {
  const id = randomUUID();
  return prisma.user.create({ data: { id, name: "Usuário", email: `${id}@ufpe.br` } });
}

const at = (hour: number) => new Date(Date.UTC(2030, 0, 1) + hour * 3_600_000);

type Status = "PENDING" | "APPROVED" | "REJECTED" | "CANCELED";

async function setup() {
  const [resource, user] = await Promise.all([createResource(), createUser()]);
  const base = { resourceId: resource.id, userId: user.id };
  // The rule lives on the days: every "book" is a request with one slot (the parent booking spans at least an hour).
  const book = async (startHour: number, endHour: number, status: Status = "PENDING", resourceId = resource.id) => {
    const parentEnd = Math.max(endHour, startHour + 1);
    const booking = await prisma.booking.create({
      data: { ...base, resourceId, startsAt: at(startHour), endsAt: at(parentEnd), status },
    });
    return prisma.bookingSlot.create({
      data: { bookingId: booking.id, resourceId, startsAt: at(startHour), endsAt: at(endHour), status },
    });
  };
  const attempt = (promise: Promise<unknown>) => promise.then(() => undefined, (e: unknown) => e);
  return { resource, user, book, attempt };
}

describe("Booking_no_overlap constraint (on BookingSlot)", () => {
  it.each([
    { name: "exact", start: 10, end: 12 },
    { name: "partial (starts inside)", start: 11, end: 13 },
    { name: "partial (ends inside)", start: 9, end: 11 },
    { name: "contained", start: 10.5, end: 11.5 },
    { name: "containing", start: 9, end: 13 },
  ])("rejects a $name overlap on the same room", async ({ start, end }) => {
    const { book, attempt } = await setup();
    await book(10, 12);

    expect(isBookingOverlapViolation(await attempt(book(start, end)))).toBe(true);
  });

  it.each([
    ["PENDING", "APPROVED"],
    ["APPROVED", "PENDING"],
    ["APPROVED", "APPROVED"],
  ] as const)("rejects %s against an existing %s booking", async (incoming, existing) => {
    const { book, attempt } = await setup();
    await book(10, 12, existing);

    expect(isBookingOverlapViolation(await attempt(book(11, 13, incoming)))).toBe(true);
  });

  it.each([
    { name: "after", start: 12, end: 13 },
    { name: "before", start: 9, end: 10 },
  ])("accepts an adjacent booking $name (end = start)", async ({ start, end }) => {
    const { book } = await setup();
    await book(10, 12);

    await expect(book(start, end)).resolves.toBeDefined();
  });

  it("accepts the same period in another room", async () => {
    const { book } = await setup();
    const other = await createResource();
    await book(10, 12);

    await expect(book(10, 12, "PENDING", other.id)).resolves.toBeDefined();
  });

  it.each(["REJECTED", "CANCELED"] as const)("ignores %s bookings when checking overlap", async (inactive) => {
    const { book } = await setup();
    await book(10, 12, inactive);

    await expect(book(10, 12, "APPROVED")).resolves.toBeDefined();
    await expect(book(10, 12, inactive)).resolves.toBeDefined();
  });

  it.each(["REJECTED", "CANCELED"] as const)(
    "rejects moving a %s booking back to PENDING over an active one",
    async (inactive) => {
      const { book, attempt } = await setup();
      await book(10, 12, "APPROVED");
      const revived = await book(11, 13, inactive);

      const error = await attempt(prisma.bookingSlot.update({ where: { id: revived.id }, data: { status: "PENDING" } }));

      expect(isBookingOverlapViolation(error)).toBe(true);
      expect((await prisma.bookingSlot.findUniqueOrThrow({ where: { id: revived.id } })).status).toBe(inactive);
    },
  );

  it("rejects moving an active booking onto another active one by changing its period", async () => {
    const { book, attempt } = await setup();
    await book(10, 12);
    const later = await book(14, 15);

    const error = await attempt(
      prisma.bookingSlot.update({ where: { id: later.id }, data: { startsAt: at(11), endsAt: at(13) } }),
    );

    expect(isBookingOverlapViolation(error)).toBe(true);
  });

  it("lets an active booking be updated without conflicting with itself", async () => {
    const { book } = await setup();
    const booking = await book(10, 12);

    await expect(
      prisma.bookingSlot.update({ where: { id: booking.id }, data: { status: "APPROVED", endsAt: at(13) } }),
    ).resolves.toBeDefined();
  });

  it("frees the slot after a booking is canceled", async () => {
    const { book } = await setup();
    const booking = await book(10, 12, "APPROVED");
    await prisma.bookingSlot.update({ where: { id: booking.id }, data: { status: "CANCELED" } });

    await expect(book(10, 12)).resolves.toBeDefined();
  });
});

describe("BookingSlot valid-period CHECK", () => {
  it.each([
    { name: "endsAt = startsAt", start: 10, end: 10 },
    { name: "endsAt < startsAt", start: 12, end: 10 },
  ])("rejects an insert with $name without flagging an overlap", async ({ start, end }) => {
    const { book, attempt } = await setup();
    const error = await attempt(book(start, end));

    expect(error).toBeDefined();
    expect(isBookingOverlapViolation(error)).toBe(false);
  });

  it("rejects an update that makes endsAt equal to startsAt", async () => {
    const { book, attempt } = await setup();
    const booking = await book(10, 12);

    const error = await attempt(prisma.bookingSlot.update({ where: { id: booking.id }, data: { endsAt: at(10) } }));

    expect(error).toBeDefined();
    expect(isBookingOverlapViolation(error)).toBe(false);
    expect((await prisma.bookingSlot.findUniqueOrThrow({ where: { id: booking.id } })).endsAt).toEqual(at(12));
  });
});

describe("constraint placement", () => {
  it("exists only on BookingSlot (and Booking keeps the valid-period CHECK)", async () => {
    const overlap = await prisma.$queryRaw<{ table: string }[]>`
      SELECT conrelid::regclass::text AS "table" FROM pg_constraint WHERE conname = 'Booking_no_overlap'`;
    expect(overlap).toEqual([{ table: '"BookingSlot"' }]);
    const checks = await prisma.$queryRaw<{ name: string }[]>`
      SELECT conname AS name FROM pg_constraint WHERE conname IN ('Booking_valid_period', 'BookingSlot_valid_period') ORDER BY 1`;
    expect(checks.map((row) => row.name)).toEqual(["BookingSlot_valid_period", "Booking_valid_period"]);
  });

  it("removes the slots with their booking (cascade)", async () => {
    const { book } = await setup();
    const slot = await book(10, 12);
    await prisma.booking.delete({ where: { id: slot.bookingId } });
    expect(await prisma.bookingSlot.count()).toBe(0);
  });
});

describe("resetDatabase", () => {
  it("empties the tables", async () => {
    await createUser();
    await resetDatabase(prisma);
    expect(await prisma.user.count()).toBe(0);
  });

  it("isolates tests: data created in one test is gone in the next", async () => {
    const { book } = await setup();
    await book(10, 12);
    await resetDatabase(prisma);

    expect(await prisma.booking.count()).toBe(0);
    expect(await prisma.resource.count()).toBe(0);
  });
});
