import type { UserProfile, UserStore } from "../domain/user.js";
import type { PrismaClient } from "./prisma-client.js";

export function createUserRepository(prisma: PrismaClient): UserStore {
  return {
    async exists(userId: string): Promise<boolean> {
      return (await prisma.user.count({ where: { id: userId } })) > 0;
    },

    async findProfile(userId: string): Promise<UserProfile | null> {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          image: true,
          isAdmin: true,
          managedCoordinations: { select: { coordinationId: true }, orderBy: { coordinationId: "asc" } },
        },
      });
      if (!user) return null;

      const { managedCoordinations, ...profile } = user;
      return { ...profile, managedCoordinationIds: managedCoordinations.map((m) => m.coordinationId) };
    },
  };
}
