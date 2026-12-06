import type { AdminBootstrapStore } from "../domain/admin-bootstrap.js";
import { fail, ok } from "../domain/outcome.js";
import { isUniqueViolation } from "./prisma-errors.js";
import type { PrismaClient } from "./prisma-client.js";

const TRANSACTION_OPTIONS = { timeout: 5000, maxWait: 2000 };
const MARKER_ID = 1;
// Written first, replaced by the real user in the same transaction (the column is not null).
const PENDING_USER_ID = "pending";

// Thrown inside the transaction to roll the marker back: returning a value would commit it.
class UserNotFound extends Error {}

export function createAdminBootstrapRepository(prisma: PrismaClient): AdminBootstrapStore {
  return {
    async promoteFirstAdmin(email) {
      try {
        return await prisma.$transaction(async (tx) => {
          // First command: the primary key lets only one transaction hold the marker.
          await tx.adminBootstrap.create({ data: { id: MARKER_ID, userId: PENDING_USER_ID } });

          const user = await tx.user.findUnique({ where: { email, emailVerified: true }, select: { id: true } });
          if (!user) throw new UserNotFound();

          await tx.adminBootstrap.update({ where: { id: MARKER_ID }, data: { userId: user.id } });
          await tx.user.update({ where: { id: user.id }, data: { isAdmin: true } });
          return ok({ userId: user.id });
        }, TRANSACTION_OPTIONS);
      } catch (error) {
        if (error instanceof UserNotFound) return fail("USER_NOT_FOUND");
        if (isUniqueViolation(error)) return fail("ALREADY_DONE");
        throw error;
      }
    },
  };
}
