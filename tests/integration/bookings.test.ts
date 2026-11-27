import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { headers } from "next/headers";
import { approveBooking, cancelBooking, rejectBooking, requestBooking } from "@/app/(protected)/bookings/actions";
import { prisma } from "@/lib/prisma";
import { bookingSessions, createBookingFixture, futureBookingPeriod, testPrisma } from "../support/booking-fixture";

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

function requestForm(resourceId: string, startsAt: Date, endsAt: Date) {
  const form = new FormData();
  form.set("resourceId", resourceId);
  form.set("startsAt", startsAt.toISOString());
  form.set("endsAt", endsAt.toISOString());
  return form;
}

function bookingForm(bookingId: string) {
  const form = new FormData();
  form.set("bookingId", bookingId);
  return form;
}

test("exige sessão para solicitar uma reserva", async () => {
  await expect(requestBooking(new FormData())).rejects.toThrow("/login");
});

test("registra a reserva pendente, recusa sobreposição e aceita horários consecutivos", async () => {
  const { requesterId, resource } = await createBookingFixture();
  const { startsAt, endsAt } = futureBookingPeriod();
  await signInAs(requesterId);

  await expect(requestBooking(requestForm(resource.id, startsAt, endsAt))).rejects.toThrow("/bookings?result=submitted");
  await expect(testPrisma.booking.findFirst({ where: { resourceId: resource.id } })).resolves.toMatchObject({
    userId: requesterId,
    startsAt,
    endsAt,
    status: "PENDING",
  });

  await expect(requestBooking(requestForm(resource.id, startsAt, endsAt))).rejects.toThrow("/bookings?result=conflict");
  const nextEnd = new Date(endsAt.getTime() + 60 * 60 * 1000);
  await expect(requestBooking(requestForm(resource.id, endsAt, nextEnd))).rejects.toThrow("/bookings?result=submitted");
  await expect(testPrisma.booking.count({ where: { resourceId: resource.id } })).resolves.toBe(2);
});

test("recusa uma solicitação para uma sala em manutenção", async () => {
  const { requesterId, resource } = await createBookingFixture();
  const { startsAt, endsAt } = futureBookingPeriod();
  await testPrisma.resource.update({
    where: { id: resource.id },
    data: { operationalStatus: "IN_MAINTENANCE" },
  });
  await signInAs(requesterId);

  await expect(requestBooking(requestForm(resource.id, startsAt, endsAt))).rejects.toThrow("/bookings?result=resource-unavailable");
  await expect(testPrisma.booking.count({ where: { resourceId: resource.id } })).resolves.toBe(0);
});

test("só o gestor da coordenação responsável pode aprovar uma solicitação pendente", async () => {
  const { requesterId, managerId, otherManagerId, resource } = await createBookingFixture();
  const booking = await testPrisma.booking.create({
    data: { resourceId: resource.id, userId: requesterId, ...futureBookingPeriod() },
  });
  const where = { id: booking.id };

  await signInAs(otherManagerId);
  await expect(approveBooking(bookingForm(booking.id))).rejects.toThrow("/review?result=unavailable");
  await expect(testPrisma.booking.findUnique({ where })).resolves.toMatchObject({ status: "PENDING" });

  await signInAs(managerId);
  await expect(approveBooking(bookingForm(booking.id))).rejects.toThrow("/review?result=approved");
  await expect(testPrisma.booking.findUnique({ where })).resolves.toMatchObject({ status: "APPROVED" });
  await expect(approveBooking(bookingForm(booking.id))).rejects.toThrow("/review?result=unavailable");
});

test("só o solicitante pode cancelar a própria reserva futura", async () => {
  const { requesterId, otherManagerId, resource } = await createBookingFixture();
  const booking = await testPrisma.booking.create({
    data: { resourceId: resource.id, userId: requesterId, status: "APPROVED", ...futureBookingPeriod() },
  });
  const where = { id: booking.id };

  await signInAs(otherManagerId);
  await expect(cancelBooking(bookingForm(booking.id))).rejects.toThrow("/dashboard?result=cancel-unavailable");
  await expect(testPrisma.booking.findUnique({ where })).resolves.toMatchObject({ status: "APPROVED" });

  await signInAs(requesterId);
  await expect(cancelBooking(bookingForm(booking.id))).rejects.toThrow("/dashboard?result=canceled");
  await expect(testPrisma.booking.findUnique({ where })).resolves.toMatchObject({ status: "CANCELED" });
});

test("exige justificativa para recusar e registra o motivo da decisão", async () => {
  const { requesterId, managerId, resource } = await createBookingFixture();
  const booking = await testPrisma.booking.create({
    data: { resourceId: resource.id, userId: requesterId, ...futureBookingPeriod() },
  });
  const form = bookingForm(booking.id);
  const where = { id: booking.id };
  await signInAs(managerId);

  form.set("reason", "   ");
  await expect(rejectBooking(form)).rejects.toThrow("/review?result=invalid");
  await expect(testPrisma.booking.findUnique({ where })).resolves.toMatchObject({ status: "PENDING" });

  form.set("reason", "  Sala reservada para aula.  ");
  await expect(rejectBooking(form)).rejects.toThrow("/review?result=rejected");
  await expect(testPrisma.booking.findUnique({ where })).resolves.toMatchObject({
    status: "REJECTED",
    rejectionReason: "Sala reservada para aula.",
  });
});
