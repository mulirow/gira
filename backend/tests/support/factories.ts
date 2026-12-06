import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/repositories/prisma-client.js";

type BookingStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELED";

export function createUser(prisma: PrismaClient, options: { isAdmin?: boolean; email?: string; name?: string } = {}) {
  const id = randomUUID();
  return prisma.user.create({
    data: {
      id,
      name: options.name ?? "Usuário de teste",
      email: options.email ?? `${id}@ufpe.br`,
      emailVerified: true,
      isAdmin: options.isAdmin ?? false,
    },
  });
}

export function createAdmin(prisma: PrismaClient) {
  return createUser(prisma, { isAdmin: true, name: "Administrador" });
}

export function createCoordination(
  prisma: PrismaClient,
  options: { name?: string; isActive?: boolean; managerIds?: string[] } = {},
) {
  return prisma.coordination.create({
    data: {
      name: options.name ?? `Coordenação ${randomUUID()}`,
      isActive: options.isActive ?? true,
      managerAssignments: { create: (options.managerIds ?? []).map((managerId) => ({ managerId })) },
    },
  });
}

export function createResource(
  prisma: PrismaClient,
  coordinationId: string,
  options: { name?: string; description?: string; operationalStatus?: "AVAILABLE" | "IN_MAINTENANCE" | "BROKEN" } = {},
) {
  return prisma.resource.create({
    data: {
      coordinationId,
      name: options.name ?? `Sala ${randomUUID()}`,
      description: options.description ?? "Sala de teste",
      operationalStatus: options.operationalStatus ?? "AVAILABLE",
    },
  });
}

let bookingSlot = 0;

// Each default booking gets its own hour two days ahead, so bookings of one resource never overlap by accident.
export function futurePeriod(slot = ++bookingSlot) {
  const startsAt = new Date();
  startsAt.setUTCDate(startsAt.getUTCDate() + 2);
  startsAt.setUTCHours(0, 0, 0, 0);
  startsAt.setUTCHours(slot % 24);
  startsAt.setUTCDate(startsAt.getUTCDate() + Math.floor(slot / 24));
  return { startsAt, endsAt: new Date(startsAt.getTime() + 60 * 60 * 1000) };
}

interface BookingDay {
  startsAt: Date;
  endsAt: Date;
}

// A booking request with one slot per day, like the app writes it: the booking holds the total interval
// and every slot copies the booking's status.
export function createBookingWithDays(
  prisma: PrismaClient,
  options: { resourceId: string; userId: string; status?: BookingStatus; days: BookingDay[] },
) {
  const status = options.status ?? "PENDING";
  const first = options.days[0];
  const last = options.days[options.days.length - 1];
  if (!first || !last) throw new Error("a booking needs at least one day");
  return prisma.booking.create({
    data: {
      resourceId: options.resourceId,
      userId: options.userId,
      status,
      startsAt: first.startsAt,
      endsAt: last.endsAt,
      slots: { create: options.days.map((day) => ({ resourceId: options.resourceId, status, ...day })) },
    },
  });
}

export function createBooking(
  prisma: PrismaClient,
  options: { resourceId: string; userId: string; status?: BookingStatus; startsAt?: Date; endsAt?: Date },
) {
  const day = options.startsAt && options.endsAt ? { startsAt: options.startsAt, endsAt: options.endsAt } : futurePeriod();
  return createBookingWithDays(prisma, { ...options, days: [day] });
}
