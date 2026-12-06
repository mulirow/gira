import { writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildApp } from "../src/app.js";
import type { Env } from "../src/config/env.js";
import type { PrismaClient } from "../src/repositories/prisma-client.js";

// Literal placeholders: the export never reads backend/.env or process.env, and never connects to the database.
const placeholderEnv: Env = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 3333,
  LOG_LEVEL: "fatal",
  DATABASE_URL: "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder",
  BETTER_AUTH_URL: "http://localhost:5173",
  BETTER_AUTH_SECRET: "placeholder-placeholder-placeholder-1234",
  GOOGLE_CLIENT_ID: "placeholder",
  GOOGLE_CLIENT_SECRET: "placeholder",
  TRUST_PROXY: "",
  FRONTEND_URL: "http://localhost:5173",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: 1,
  SMTP_SECURE: false,
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  MAIL_FROM: "Gira <nao-responda@gira.local>",
};

export const OPENAPI_PATH = fileURLToPath(new URL("../openapi.json", import.meta.url));

// Same text the file must contain: 2-space JSON with a final newline.
export async function generateOpenapi(): Promise<string> {
  // No query is made while the document is built, so a stand-in client is enough.
  const app = buildApp(placeholderEnv, { prisma: {} as PrismaClient, mailer: { send: async () => ({ messageId: "" }) } });
  await app.ready();
  const text = `${JSON.stringify(app.swagger(), null, 2)}\n`;
  await app.close();
  return text;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(OPENAPI_PATH, await generateOpenapi());
}
