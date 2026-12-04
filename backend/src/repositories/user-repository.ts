import type { PrismaClient } from "./prisma-client.js";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  image: string | null;
  isAdmin: boolean;
  managedCoordinationIds: string[];
}

export function createUserRepository(prisma: PrismaClient) {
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

export type UserRepository = ReturnType<typeof createUserRepository>;
