"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";

function formString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function resultUrl(result: string, coordinationId?: string) {
  const query = new URLSearchParams({ result });
  if (coordinationId) query.set("coordinationId", coordinationId);
  return `/admin/spaces?${query}`;
}

function isUniqueConstraintError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function isForeignKeyConstraintError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2003";
}

export async function createCoordination(formData: FormData) {
  await requireAdmin();
  const name = formString(formData, "name");

  if (name.length < 2 || name.length > 100) {
    redirect(resultUrl("invalid-name"));
  }

  try {
    const coordination = await prisma.coordination.create({ data: { name } });
    revalidatePath("/admin/spaces");
    redirect(resultUrl("created", coordination.id));
  } catch (error) {
    if (isUniqueConstraintError(error)) redirect(resultUrl("name-taken"));
    throw error;
  }
}

export async function updateCoordination(formData: FormData) {
  await requireAdmin();
  const coordinationId = formString(formData, "coordinationId");
  const name = formString(formData, "name");

  if (!coordinationId || name.length < 2 || name.length > 100) {
    redirect(resultUrl("invalid-name", coordinationId));
  }

  try {
    const result = await prisma.coordination.updateMany({
      where: { id: coordinationId, isActive: true },
      data: { name },
    });
    revalidatePath("/admin/spaces");
    redirect(resultUrl(result.count === 1 ? "updated" : "unavailable", coordinationId));
  } catch (error) {
    if (isUniqueConstraintError(error)) redirect(resultUrl("name-taken", coordinationId));
    throw error;
  }
}

export async function assignCoordinationManager(formData: FormData) {
  await requireAdmin();
  const coordinationId = formString(formData, "coordinationId");
  const managerId = formString(formData, "managerId");

  if (!coordinationId || !managerId) redirect(resultUrl("unavailable", coordinationId));

  const coordination = await prisma.coordination.findFirst({ where: { id: coordinationId, isActive: true } });
  const user = await prisma.user.findUnique({ where: { id: managerId }, select: { id: true } });
  if (!coordination || !user) redirect(resultUrl("unavailable", coordinationId));

  await prisma.coordinationManager.upsert({
    where: { coordinationId_managerId: { coordinationId, managerId } },
    create: { coordinationId, managerId },
    update: {},
  });
  revalidatePath("/admin/spaces");
  redirect(resultUrl("manager-assigned", coordinationId));
}

export async function revokeCoordinationManager(formData: FormData) {
  await requireAdmin();
  const coordinationId = formString(formData, "coordinationId");
  const managerId = formString(formData, "managerId");

  if (!coordinationId || !managerId) redirect(resultUrl("unavailable", coordinationId));

  await prisma.coordinationManager.deleteMany({ where: { coordinationId, managerId } });
  revalidatePath("/admin/spaces");
  redirect(resultUrl("manager-revoked", coordinationId));
}

export async function archiveCoordination(formData: FormData) {
  await requireAdmin();
  const coordinationId = formString(formData, "coordinationId");
  if (!coordinationId) redirect(resultUrl("unavailable"));

  const now = new Date();
  const result = await prisma.$transaction(async (transaction) => {
    const blockingBooking = await transaction.booking.findFirst({
      where: {
        resource: { coordination: { id: coordinationId } },
        OR: [
          { status: "PENDING" },
          { status: "APPROVED", endsAt: { gt: now } },
        ],
      },
      select: { id: true },
    });

    if (blockingBooking) return "has-bookings";

    const archived = await transaction.coordination.updateMany({
      where: { id: coordinationId, isActive: true },
      data: { isActive: false },
    });
    if (archived.count !== 1) return "unavailable";

    await transaction.coordinationManager.deleteMany({ where: { coordinationId } });
    return "archived";
  });

  revalidatePath("/admin/spaces");
  revalidatePath("/resources");
  revalidatePath("/bookings");
  redirect(resultUrl(result, coordinationId));
}

export async function restoreCoordination(formData: FormData) {
  await requireAdmin();
  const coordinationId = formString(formData, "coordinationId");
  if (!coordinationId) redirect(resultUrl("unavailable"));

  const result = await prisma.coordination.updateMany({
    where: { id: coordinationId, isActive: false },
    data: { isActive: true },
  });
  revalidatePath("/admin/spaces");
  revalidatePath("/resources");
  revalidatePath("/bookings");
  redirect(resultUrl(result.count === 1 ? "restored" : "unavailable", coordinationId));
}

export async function deleteCoordination(formData: FormData) {
  await requireAdmin();
  const coordinationId = formString(formData, "coordinationId");
  if (!coordinationId) redirect(resultUrl("unavailable"));

  try {
    const result = await prisma.$transaction(async (transaction) => {
      const coordination = await transaction.coordination.findUnique({
        where: { id: coordinationId },
        select: { id: true },
      });
      if (!coordination) return "unavailable";

      const booking = await transaction.booking.findFirst({
        where: { resource: { coordination: { id: coordinationId } } },
        select: { id: true },
      });
      if (booking) return "has-bookings";

      await transaction.resource.deleteMany({ where: { coordination: { id: coordinationId } } });
      await transaction.coordination.delete({ where: { id: coordinationId } });
      return "deleted";
    });

    if (result !== "deleted") {
      redirect(resultUrl(result === "has-bookings" ? "space-has-bookings" : "unavailable", coordinationId));
    }
  } catch (error) {
    if (isForeignKeyConstraintError(error)) redirect(resultUrl("space-has-bookings", coordinationId));
    throw error;
  }

  revalidatePath("/admin/spaces");
  revalidatePath("/resources");
  revalidatePath("/resources/manage");
  revalidatePath("/bookings");
  redirect(resultUrl("deleted", coordinationId));
}
