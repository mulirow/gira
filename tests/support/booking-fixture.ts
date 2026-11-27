import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { testUtils } from "better-auth/plugins";
import { PrismaClient } from "../../src/generated/prisma/client";

const databaseUrl = process.env.GIRA_TEST_DATABASE_URL;
if (!databaseUrl || databaseUrl !== process.env.DATABASE_URL) {
  throw new Error("Execute a suíte pelo script npm para usar o PostgreSQL de teste.");
}

export const testPrisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const testAuth = betterAuth({
  database: prismaAdapter(testPrisma, { provider: "postgresql" }),
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  plugins: [testUtils()],
});

export async function bookingSessions() {
  return (await testAuth.$context).test;
}

export async function createBookingFixture() {
  const id = randomUUID();
  const requesterId = `solicitante-${id}`;
  const managerId = `gestor-${id}`;
  const otherManagerId = `outro-gestor-${id}`;
  await testPrisma.user.createMany({
    data: [
      { id: requesterId, name: "Solicitante", email: `${requesterId}@ufpe.br`, emailVerified: true },
      { id: managerId, name: "Gestor de Design", email: `${managerId}@ufpe.br`, emailVerified: true },
      { id: otherManagerId, name: "Gestor de Letras", email: `${otherManagerId}@ufpe.br`, emailVerified: true },
    ],
  });

  const coordination = await testPrisma.coordination.create({
    data: {
      name: `Design ${id}`,
      managerAssignments: { create: { managerId } },
      resources: { create: { name: "Sala 12", description: "Sala de teste" } },
    },
    include: { resources: true },
  });
  await testPrisma.coordination.create({
    data: {
      name: `Letras ${id}`,
      managerAssignments: { create: { managerId: otherManagerId } },
    },
  });

  return { requesterId, managerId, otherManagerId, coordination, resource: coordination.resources[0] };
}

export function futureBookingPeriod() {
  const startsAt = new Date();
  startsAt.setUTCDate(startsAt.getUTCDate() + 2);
  startsAt.setUTCHours(13, 0, 0, 0);
  const endsAt = new Date(startsAt);
  endsAt.setUTCHours(14);
  return { startsAt, endsAt };
}
