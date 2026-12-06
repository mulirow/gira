import type { PrismaClient } from "./prisma-client.js";

export function createHealthRepository(prisma: PrismaClient) {
  return {
    async pingDatabase(): Promise<void> {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}

export type HealthRepository = ReturnType<typeof createHealthRepository>;
