import type { Writable } from "node:stream";
import { buildApp } from "../../src/app.js";
import type { Env } from "../../src/config/env.js";
import type { PrismaClient } from "../../src/repositories/prisma-client.js";
import { getTestPrisma } from "../support/database.js";

export const testEnv: Env = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 3333,
  LOG_LEVEL: "fatal",
  DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5432/gira_test",
  BETTER_AUTH_URL: "http://localhost:3333",
  BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
  GOOGLE_CLIENT_ID: "gira-test.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "gira-test-secret",
  FRONTEND_URL: "http://localhost:5173",
  // Inert: the closed port 1 means no test can send an e-mail by accident.
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: 1,
  SMTP_SECURE: false,
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  MAIL_FROM: "Gira <nao-responda@gira.local>",
};

interface TestAppOptions {
  env?: Env;
  prisma?: PrismaClient;
  logStream?: Writable;
}

export function buildTestApp({ env = testEnv, prisma = getTestPrisma(), logStream }: TestAppOptions = {}) {
  return buildApp(env, { prisma, logStream });
}
