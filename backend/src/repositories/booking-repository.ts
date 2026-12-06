import type {
  AvailabilitySlot,
  BookingActionTarget,
  BookingStore,
  MyBookingView,
  ReviewBookingView,
} from "../domain/booking.js";
import { fail, ok } from "../domain/outcome.js";
import { isBookingOverlapViolation } from "./prisma-errors.js";
import type { PrismaClient } from "./prisma-client.js";

const TRANSACTION_OPTIONS = { timeout: 5000, maxWait: 2000 };

// The select is the barrier: userId never leaves the repository in a BookingView.
const bookingSelect = {
  id: true,
  resourceId: true,
  startsAt: true,
  endsAt: true,
  status: true,
  rejectionReason: true,
  createdAt: true,
} as const;

export function createBookingRepository(prisma: PrismaClient): BookingStore {
  return {
    // FOR SHARE on the resource and its coordination blocks a concurrent archive/delete (FOR UPDATE)
    // until this commits. The overlap itself is decided by the Booking_no_overlap constraint.
    async create(input) {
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

          return ok(await tx.booking.create({ data: input, select: bookingSelect }));
        }, TRANSACTION_OPTIONS);
      } catch (error) {
        if (isBookingOverlapViolation(error)) return fail("CONFLICT");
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

    // Conditional update: the expected status (and time/owner) is part of the where, so the loser of a race gets count 0.
    async transition(id, change) {
      const where = {
        id,
        status: { in: [...change.from] },
        ...(change.startsAfter ? { startsAt: { gt: change.startsAfter } } : {}),
        ...(change.userId ? { userId: change.userId } : {}),
      };
      const data = { status: change.to, ...(change.rejectionReason !== undefined ? { rejectionReason: change.rejectionReason } : {}) };
      return prisma.$transaction(async (tx) => {
        const { count } = await tx.booking.updateMany({ where, data });
        if (count === 0) return fail("STATE_CHANGED");
        return ok(await tx.booking.findUniqueOrThrow({ where: { id }, select: bookingSelect }));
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
      return rows.map(({ resource, ...booking }) => ({
        ...booking,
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
      return rows.map(({ resource, user, ...booking }) => ({
        ...booking,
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
      const rows = await prisma.booking.findMany({
        where: { resourceId, status: { in: ["PENDING", "APPROVED"] }, startsAt: { lt: to }, endsAt: { gt: from } },
        select: { startsAt: true, endsAt: true, status: true },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      });
      return rows as AvailabilitySlot[];
    },
  };
}
