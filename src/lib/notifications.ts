import type { BookingStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Status que geram notificação quando alterados por um gestor.
 * PENDING nunca é um "novo status" (é o inicial), por isso fica de fora.
 */
type NotifiableStatus = Exclude<BookingStatus, "PENDING">;

/**
 * Cria a notificação da mudança de status de uma reserva.
 *
 * Recebe o client da transação (e não o `prisma` global) de propósito:
 * assim a notificação é gravada na MESMA transação que muda o status.
 * Ou as duas coisas acontecem, ou nenhuma acontece.
 */
export async function createBookingStatusNotification(
  transaction: Prisma.TransactionClient,
  bookingId: string,
  status: NotifiableStatus,
) {
  const booking = await transaction.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      userId: true,
      startsAt: true,
      endsAt: true,
      rejectionReason: true,
      resource: { select: { name: true, coordination: { select: { name: true } } } },
    },
  });

  await transaction.notification.create({
    data: {
      userId: booking.userId,
      bookingId,
      status,
      resourceName: booking.resource.name,
      resourceLocation: booking.resource.coordination.name,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      reason: status === "REJECTED" ? booking.rejectionReason : null,
    },
  });
}

export function countUnreadNotifications(userId: string) {
  return prisma.notification.count({ where: { userId, readAt: null } });
}
