import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import type { BrowserContext } from "@playwright/test";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { testUtils } from "better-auth/plugins";
import { PrismaClient } from "../../backend/src/generated/prisma/client.ts";
import { loadE2eEnv } from "./env.ts";

const { DATABASE_URL, BETTER_AUTH_SECRET } = process.env;
if (!DATABASE_URL || !BETTER_AUTH_SECRET) throw new Error("Run `npm run test:e2e`.");

export const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });

// A second better-auth instance (same database, secret and baseURL as the app) that can mint sessions.
// testUtils never belongs to backend/src.
const testAuth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  baseURL: `http://localhost:${loadE2eEnv().webPort}`,
  basePath: "/api/auth",
  secret: BETTER_AUTH_SECRET,
  plugins: [testUtils()],
});

export async function signInAs(context: BrowserContext, userId: string) {
  const { test } = await testAuth.$context;
  await context.clearCookies();
  await context.addCookies(await test.getCookies({ userId, domain: "localhost" }));
}

export const uid = () => randomUUID().slice(0, 8);

// Scrypt hash in the same format better-auth verifies at sign-in (lets a test seed a password account
// without spending the sign-up rate limit).
export async function hashPassword(password: string) {
  return (await testAuth.$context).password.hash(password);
}
