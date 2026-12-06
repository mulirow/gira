import { localDayKey } from "../domain/booking-days.js";
import type {
  AvailabilitySlot,
  BookingActionTarget,
  BookingCreateOutcome,
  BookingStore,
  BookingView,
  MyBookingView,
  ReviewBookingView,
} from "../domain/booking.js";
import { fail, ok } from "../domain/outcome.js";
import { isBookingOverlapViolation, isLockRace } from "./prisma-errors.js";
import type { PrismaClient } from "./prisma-client.js";

const TRANSACTION_OPTIONS = { timeout: 5000, maxWait: 2000 };

// The select is the barrier: userId never leaves the repository in a BookingView, and the days carry no slot id.
const bookingSelect = {
  id: true,
  resourceId: true,
  startsAt: true,
  endsAt: true,
  status: true,
  rejectionReason: true,
  createdAt: true,
  slots: { select: { startsAt: true, endsAt: true }, orderBy: { startsAt: "asc" } },
} as const;

function toView<Row extends { slots: { startsAt: Date; endsAt: Date }[] }>(row: Row): Omit<Row, "slots"> & Pick<BookingView, "days"> {
  const { slots, ...booking } = row;
  return { ...booking, days: slots };
}

// Thrown inside the transaction to roll the whole request back when one day cannot be booked.
class SlotConflict extends Error {
  constructor(readonly day: string) {
    super("slot conflict");
  }
}

export function createBookingRepository(prisma: PrismaClient): BookingStore {
  return {
    // FOR SHARE on the resource and its coordination blocks a concurrent archive/delete (FOR UPDATE)
    // until this commits. The overlap itself is decided by the Booking_no_overlap constraint on the days,
    // inserted in ascending order so two requests lock their shared days in the same order.
    async create(input): Promise<BookingCreateOutcome> {
      const first = input.days[0];
      const last = input.days[input.days.length - 1];
      if (!first || !last) throw new Error("a booking needs at least one day");
      try {
        return await prisma.$transaction(async (tx) => {
          const rows = await tx.$queryRaw<{ operationalStatus: string; isActive: boolean }[]>`
            SELECT r."operationalStatus"::text AS "operationalStatus", c."isActive"
            FROM "Resource" r JOIN "Coordination" c ON c.id = r."coordinationId"
            WHERE r.id = ${input.resourceId}
            FOR SHARE OF r, c`;
          const resource = rows[0];
          if (!resource) return fail("RESOURCE_NOT_FOUND");
          if (resource.operationalStatus !== "AVAILABLE" || !resource.isActive) return fail("RESOURCE_UNAVAILABLE");

          const booking = await tx.booking.create({
            data: { resourceId: input.resourceId, userId: input.userId, startsAt: first.startsAt, endsAt: last.endsAt },
            select: { id: true },
          });
          for (const day of input.days) {
            try {
              await tx.bookingSlot.create({
                data: { bookingId: booking.id, resourceId: input.resourceId, ...day, status: "PENDING" },
              });
            } catch (error) {
              if (isBookingOverlapViolation(error) || isLockRace(error)) throw new SlotConflict(localDayKey(day.startsAt));
              throw error;
            }
          }
          const created = await tx.booking.findUniqueOrThrow({ where: { id: booking.id }, select: bookingSelect });
          return ok(toView(created));
        }, TRANSACTION_OPTIONS);
      } catch (error) {
        if (error instanceof SlotConflict) return { ok: false, reason: "CONFLICT", day: error.day };
        // A deadlock or write conflict that surfaced outside a slot insert is still a lost race.
        if (isLockRace(error)) return { ok: false, reason: "CONFLICT", day: localDayKey(first.startsAt) };
        throw error;
      }
    },

    async findForAction(id): Promise<BookingActionTarget | null> {
      const row = await prisma.booking.findUnique({
        where: { id },
        select: { status: true, startsAt: true, userId: true, resource: { select: { coordinationId: true } } },
      });
      if (!row) return null;
      const { resource, ...booking } = row;
      return { ...booking, coordinationId: resource.coordinationId };
    },

    // The only place that writes Booking.status. Conditional update (the expected status, time and owner are
    // in the where, so the loser of a race gets count 0) and, only then, the same status on every slot,
    // in the same transaction: a slot never disagrees with its booking.
    async transition(id, change) {
      const where = {
        id,
        status: { in: [...change.from] },
        ...(change.startsAfter ? { startsAt: { gt: change.startsAfter } } : {}),
        ...(change.userId ? { userId: change.userId } : {}),
      };
      const data = {
        status: change.to,
        ...(change.rejectionReason !== undefined ? { rejectionReason: change.rejectionReason } : {}),
      };
      return prisma.$transaction(async (tx) => {
        const { count } = await tx.booking.updateMany({ where, data });
        if (count === 0) return fail("STATE_CHANGED");
        await tx.bookingSlot.updateMany({ where: { bookingId: id }, data: { status: change.to } });
        return ok(toView(await tx.booking.findUniqueOrThrow({ where: { id }, select: bookingSelect })));
      }, TRANSACTION_OPTIONS);
    },

    async listByRequester(userId): Promise<MyBookingView[]> {
      const rows = await prisma.booking.findMany({
        where: { userId },
        select: {
          ...bookingSelect,
          resource: { select: { id: true, name: true, coordination: { select: { name: true } } } },
        },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      });
      return rows.map(({ resource, ...row }) => ({
        ...toView(row),
        resource: { id: resource.id, name: resource.name, coordinationName: resource.coordination.name },
      }));
    },

    async listReviewQueue(coordinationIds, now): Promise<ReviewBookingView[]> {
      if (coordinationIds.length === 0) return [];
      const rows = await prisma.booking.findMany({
        where: {
          resource: { coordinationId: { in: [...coordinationIds] } },
          OR: [{ status: "PENDING" }, { status: "APPROVED", startsAt: { gt: now } }],
        },
        select: {
          ...bookingSelect,
          user: { select: { id: true, name: true, email: true } },
          resource: { select: { id: true, name: true, coordination: { select: { id: true, name: true } } } },
        },
        orderBy: [{ status: "asc" }, { createdAt: "asc" }, { startsAt: "asc" }, { id: "asc" }],
      });
      return rows.map(({ resource, user, ...row }) => ({
        ...toView(row),
        resource: {
          id: resource.id,
          name: resource.name,
          coordinationId: resource.coordination.id,
          coordinationName: resource.coordination.name,
        },
        requester: user,
      }));
    },

    async monthAvailability(resourceId, from, to): Promise<AvailabilitySlot[] | null> {
      const resource = await prisma.resource.findFirst({
        where: { id: resourceId, operationalStatus: "AVAILABLE", coordination: { isActive: true } },
        select: { id: true },
      });
      if (!resource) return null;
      const rows = await prisma.bookingSlot.findMany({
        where: { resourceId, status: { in: ["PENDING", "APPROVED"] }, startsAt: { lt: to }, endsAt: { gt: from } },
        select: { startsAt: true, endsAt: true, status: true },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      });
      return rows as AvailabilitySlot[];
    },
  };
}
