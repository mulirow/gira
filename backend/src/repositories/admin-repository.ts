import type { AdminStore, AdminUser } from "../domain/admin.js";
import { fail, ok } from "../domain/outcome.js";
import { isLockRace } from "./prisma-errors.js";
import type { PrismaClient } from "./prisma-client.js";

const TRANSACTION_OPTIONS = { timeout: 5000, maxWait: 2000 };
const MAX_RESULTS = 20;

// The select is the barrier: only these fields ever leave the repository.
const adminUserSelect = { id: true, name: true, email: true, isAdmin: true } as const;

// LIKE treats \, % and _ as special: escape them so the search is a plain "contains".
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function createAdminRepository(prisma: PrismaClient): AdminStore {
  return {
    listAdmins(): Promise<AdminUser[]> {
      return prisma.user.findMany({
        where: { isAdmin: true },
        select: adminUserSelect,
        orderBy: [{ name: "asc" }, { id: "asc" }],
      });
    },

    searchUsers(query): Promise<AdminUser[]> {
      const text = escapeLike(query);
      return prisma.user.findMany({
        where: {
          OR: [
            { name: { contains: text, mode: "insensitive" } },
            { email: { contains: text, mode: "insensitive" } },
          ],
        },
        select: adminUserSelect,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: MAX_RESULTS,
      });
    },

    async grantAdmin(actorId, userId, canBeAdmin) {
      // The service checked the session's isAdmin earlier in the request; confirm it still holds before writing.
      const actor = await prisma.user.findUnique({ where: { id: actorId, isAdmin: true }, select: { id: true } });
      if (!actor) return fail("FORBIDDEN");
      const user = await prisma.user.findUnique({ where: { id: userId, emailVerified: true }, select: adminUserSelect });
      if (!user || !canBeAdmin(user.email)) return fail("USER_NOT_FOUND");
      if (user.isAdmin) return ok({ user, changed: false });

      const granted = await prisma.user.update({ where: { id: userId }, data: { isAdmin: true }, select: adminUserSelect });
      return ok({ user: granted, changed: true });
    },

    // The admin rows are locked in a fixed order (id), so two admins revoking each other queue up instead of
    // deadlocking; the second one then sees the first one's change and counts the admins that are left.
    async revokeAdmin(actorId, userId) {
      try {
        return await prisma.$transaction(async (tx) => {
          const admins = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM "User" WHERE "isAdmin" ORDER BY id FOR UPDATE`;
          // An actor revoked a moment ago must not revoke anyone else: the locked rows are the current admins.
          if (!admins.some((admin) => admin.id === actorId)) return fail("FORBIDDEN");
          const user = await tx.user.findUnique({ where: { id: userId }, select: adminUserSelect });
          if (!user) return fail("USER_NOT_FOUND");
          if (!user.isAdmin) return ok({ user, changed: false });
          if (admins.length <= 1) return fail("LAST_ADMIN");

          await tx.user.updateMany({ where: { id: userId, isAdmin: true }, data: { isAdmin: false } });
          return ok({ user: { ...user, isAdmin: false }, changed: true });
        }, TRANSACTION_OPTIONS);
      } catch (error) {
        // Lost a lock race: nothing was changed, and the safe answer is to refuse.
        if (isLockRace(error)) return fail("LAST_ADMIN");
        throw error;
      }
    },
  };
}
