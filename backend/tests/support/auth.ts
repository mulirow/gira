import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { testUtils } from "better-auth/plugins";
import type { PrismaClient } from "../../src/repositories/prisma-client.js";
import { testEnv } from "../integration/helpers.js";

// Separate better-auth instance (same database, secret and baseURL as the app) that can mint sessions.
// testUtils must never be part of src/.
export async function createSessionFactory(prisma: PrismaClient) {
  const testAuth = betterAuth({
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    baseURL: testEnv.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret: testEnv.BETTER_AUTH_SECRET,
    plugins: [testUtils()],
  });
  return (await testAuth.$context).test;
}

export async function createUser(prisma: PrismaClient, options: { isAdmin?: boolean; email?: string } = {}) {
  const id = randomUUID();
  return prisma.user.create({
    data: {
      id,
      name: "Usuário de teste",
      email: options.email ?? `${id}@ufpe.br`,
      emailVerified: true,
      isAdmin: options.isAdmin ?? false,
    },
  });
}
