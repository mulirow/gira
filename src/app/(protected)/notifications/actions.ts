"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

async function requireSession() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  return session;
}

function notificationIdFrom(formData: FormData) {
  const value = formData.get("notificationId");
  return typeof value === "string" && value.length > 0 ? value : null;
}

// O filtro por userId impede que alguém marque a notificação de OUTRA pessoa
// só trocando o id no formulário (falha conhecida como IDOR).
// O filtro readAt: null preserva a data da primeira leitura.
async function markAsRead(notificationId: string, userId: string) {
  await prisma.notification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: new Date() },
  });
}

export async function markNotificationAsRead(formData: FormData) {
  const session = await requireSession();
  const notificationId = notificationIdFrom(formData);

  if (notificationId) await markAsRead(notificationId, session.user.id);

  redirect("/notifications");
}

/** Interagir com a notificação (abrir a reserva) também conta como leitura. */
export async function openNotification(formData: FormData) {
  const session = await requireSession();
  const notificationId = notificationIdFrom(formData);

  if (notificationId) await markAsRead(notificationId, session.user.id);

  redirect("/dashboard");
}

export async function markAllNotificationsAsRead() {
  const session = await requireSession();

  await prisma.notification.updateMany({
    where: { userId: session.user.id, readAt: null },
    data: { readAt: new Date() },
  });

  redirect("/notifications");
}
