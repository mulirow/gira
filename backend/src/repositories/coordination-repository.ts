import type { Prisma } from "../generated/prisma/client.js";
import { isForeignKeyViolation, isRecordNotFound, isUniqueViolation } from "./prisma-errors.js";
import type { PrismaClient } from "./prisma-client.js";

export interface Person {
  id: string;
  name: string;
  email: string;
}

export interface CoordinationView {
  id: string;
  name: string;
  isActive: boolean;
  resourceCount: number;
  managers: Person[];
}

// Expected outcomes are values, not exceptions: the service turns the reasons into DomainErrors.
export type Outcome<T, Reason extends string> = { ok: true; value: T } | { ok: false; reason: Reason };

const ok = <T>(value: T) => ({ ok: true, value }) as const;
const fail = <Reason extends string>(reason: Reason) => ({ ok: false, reason }) as const;

const TRANSACTION_OPTIONS = { timeout: 5000, maxWait: 2000 };
const MAX_CANDIDATES = 10;

const viewSelect = {
  id: true,
  name: true,
  isActive: true,
  _count: { select: { resources: true } },
  managerAssignments: {
    select: { manager: { select: { id: true, name: true, email: true } } },
    orderBy: { assignedAt: "asc" },
  },
} satisfies Prisma.CoordinationSelect;

type ViewRow = Prisma.CoordinationGetPayload<{ select: typeof viewSelect }>;

function toView(row: ViewRow): CoordinationView {
  return {
    id: row.id,
    name: row.name,
    isActive: row.isActive,
    resourceCount: row._count.resources,
    managers: row.managerAssignments.map(({ manager }) => manager),
  };
}

async function readView(db: Prisma.TransactionClient | PrismaClient, id: string): Promise<CoordinationView | null> {
  const row = await db.coordination.findUnique({ where: { id }, select: viewSelect });
  return row ? toView(row) : null;
}

type LockMode = "UPDATE" | "SHARE";

// Locks the coordination row until the transaction ends. Returns null when it does not exist.
async function lockCoordination(tx: Prisma.TransactionClient, id: string, mode: LockMode) {
  const rows =
    mode === "UPDATE"
      ? await tx.$queryRaw<{ isActive: boolean }[]>`SELECT "isActive" FROM "Coordination" WHERE id = ${id} FOR UPDATE`
      : await tx.$queryRaw<{ isActive: boolean }[]>`SELECT "isActive" FROM "Coordination" WHERE id = ${id} FOR SHARE`;
  return rows[0] ?? null;
}

// LIKE treats \, % and _ as special: escape them so the search is a plain "contains".
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function createCoordinationRepository(prisma: PrismaClient) {
  return {
    async list(): Promise<CoordinationView[]> {
      const rows = await prisma.coordination.findMany({
        select: viewSelect,
        orderBy: [{ isActive: "desc" }, { name: "asc" }, { id: "asc" }],
      });
      return rows.map(toView);
    },

    findById(id: string): Promise<CoordinationView | null> {
      return readView(prisma, id);
    },

    async create(name: string): Promise<Outcome<CoordinationView, "NAME_TAKEN">> {
      try {
        const row = await prisma.coordination.create({ data: { name }, select: viewSelect });
        return ok(toView(row));
      } catch (error) {
        if (isUniqueViolation(error)) return fail("NAME_TAKEN");
        throw error;
      }
    },

    async rename(id: string, name: string): Promise<Outcome<CoordinationView, "NOT_FOUND" | "ARCHIVED" | "NAME_TAKEN">> {
      try {
        const { count } = await prisma.coordination.updateMany({ where: { id, isActive: true }, data: { name } });
        const view = await readView(prisma, id);
        if (count === 1 && view) return ok(view);
        return fail(view ? "ARCHIVED" : "NOT_FOUND");
      } catch (error) {
        if (isUniqueViolation(error)) return fail("NAME_TAKEN");
        throw error;
      }
    },

    // The row lock makes "no blocking booking" and "mark archived" one atomic step.
    archive(id: string, now: Date): Promise<Outcome<CoordinationView, "NOT_FOUND" | "ARCHIVED" | "HAS_ACTIVE_BOOKINGS">> {
      return prisma.$transaction(async (tx) => {
        const locked = await lockCoordination(tx, id, "UPDATE");
        if (!locked) return fail("NOT_FOUND");
        if (!locked.isActive) return fail("ARCHIVED");

        const blocking = await tx.booking.findFirst({
          where: {
            resource: { coordinationId: id },
            OR: [{ status: "PENDING" }, { status: "APPROVED", endsAt: { gt: now } }],
          },
          select: { id: true },
        });
        if (blocking) return fail("HAS_ACTIVE_BOOKINGS");

        await tx.coordination.update({ where: { id }, data: { isActive: false } });
        await tx.coordinationManager.deleteMany({ where: { coordinationId: id } });
        const view = await readView(tx, id);
        return view ? ok(view) : fail("NOT_FOUND");
      }, TRANSACTION_OPTIONS);
    },

    async restore(id: string): Promise<Outcome<CoordinationView, "NOT_FOUND" | "NOT_ARCHIVED">> {
      const { count } = await prisma.coordination.updateMany({ where: { id, isActive: false }, data: { isActive: true } });
      const view = await readView(prisma, id);
      if (count === 1 && view) return ok(view);
      return fail(view ? "NOT_ARCHIVED" : "NOT_FOUND");
    },

    async delete(id: string): Promise<Outcome<null, "NOT_FOUND" | "HAS_BOOKINGS">> {
      try {
        return await prisma.$transaction(async (tx) => {
          if (!(await lockCoordination(tx, id, "UPDATE"))) return fail("NOT_FOUND");

          const anyBooking = await tx.booking.findFirst({
            where: { resource: { coordinationId: id } },
            select: { id: true },
          });
          if (anyBooking) return fail("HAS_BOOKINGS");

          await tx.resource.deleteMany({ where: { coordinationId: id } });
          await tx.coordinationManager.deleteMany({ where: { coordinationId: id } });
          await tx.coordination.delete({ where: { id } });
          return ok(null);
        }, TRANSACTION_OPTIONS);
      } catch (error) {
        if (isForeignKeyViolation(error)) return fail("HAS_BOOKINGS");
        if (isRecordNotFound(error)) return fail("NOT_FOUND");
        throw error;
      }
    },

    // FOR SHARE blocks a concurrent archive (FOR UPDATE) until this commits, so a manager can
    // never end up attached to an archived coordination.
    async assignManager(
      id: string,
      userId: string,
    ): Promise<Outcome<null, "NOT_FOUND" | "ARCHIVED" | "USER_NOT_FOUND">> {
      try {
        return await prisma.$transaction(async (tx) => {
          const locked = await lockCoordination(tx, id, "SHARE");
          if (!locked) return fail("NOT_FOUND");
          if (!locked.isActive) return fail("ARCHIVED");

          await tx.coordinationManager.upsert({
            where: { coordinationId_managerId: { coordinationId: id, managerId: userId } },
            create: { coordinationId: id, managerId: userId },
            update: {},
          });
          return ok(null);
        }, TRANSACTION_OPTIONS);
      } catch (error) {
        if (isForeignKeyViolation(error)) return fail("USER_NOT_FOUND");
        throw error;
      }
    },

    async revokeManager(id: string, userId: string): Promise<void> {
      await prisma.coordinationManager.deleteMany({ where: { coordinationId: id, managerId: userId } });
    },

    searchManagerCandidates(id: string, query: string): Promise<Person[]> {
      const text = escapeLike(query);
      return prisma.user.findMany({
        where: {
          managedCoordinations: { none: { coordinationId: id } },
          OR: [
            { name: { contains: text, mode: "insensitive" } },
            { email: { contains: text, mode: "insensitive" } },
          ],
        },
        select: { id: true, name: true, email: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: MAX_CANDIDATES,
      });
    },
  };
}

export type CoordinationRepository = ReturnType<typeof createCoordinationRepository>;
