import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

// Runs the real eslint config over snippets: the architecture rule must actually block these imports.
const backendDir = fileURLToPath(new URL("../..", import.meta.url));
let eslint: ESLint;

beforeAll(() => {
  eslint = new ESLint({ cwd: backendDir });
});

async function restrictedImportErrors(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath: `${backendDir}${filePath}` });
  return (result?.messages ?? []).filter((message) => message.ruleId === "no-restricted-imports");
}

const blocked = [
  'import { z } from "zod";',
  'import { z } from "zod/v4";',
  'import Fastify from "fastify";',
  'import type { FastifyRequest } from "fastify";',
  'import type { ZodTypeProvider } from "fastify-type-provider-zod";',
  'import { x } from "@fastify/swagger";',
  'import { errorResponseSchema } from "../schemas/common.js";',
  'import { PrismaClient } from "../generated/prisma/client.js";',
  'import type { PrismaClient } from "../generated/prisma/client.js";',
  'import { PrismaPg } from "@prisma/adapter-pg";',
  'import pg from "pg";',
  'import { Pool } from "pg/lib/pool";',
  'import { betterAuth } from "better-auth";',
  'import { createPrismaClient } from "../repositories/prisma-client.js";',
  'import { PrismaClient } from "../repositories/prisma-client.js";',
  'import * as client from "../repositories/prisma-client.js";',
];

const allowed = [
  'import type { PrismaClient } from "../repositories/prisma-client.js";',
  'import { type PrismaClient } from "../repositories/prisma-client.js";',
  'import type { UserProfile } from "../repositories/user-repository.js";',
  'import { DomainError } from "../lib/errors.js";',
];

describe.each(["src/services/example.ts", "src/policies/example.ts"])("lint rule in %s", (filePath) => {
  it.each(blocked)("blocks %s", async (code) => {
    expect(await restrictedImportErrors(`${code}\nexport const x = 1;\n`, filePath)).not.toHaveLength(0);
  });

  it.each(allowed)("allows %s", async (code) => {
    expect(await restrictedImportErrors(`${code}\nexport const x = 1;\n`, filePath)).toHaveLength(0);
  });
});

describe("outside services and policies", () => {
  it.each(["src/routes/example.ts", "src/repositories/example.ts", "src/lib/example.ts"])(
    "the same imports are fine in %s",
    async (filePath) => {
      const code = 'import { z } from "zod";\nimport { createPrismaClient } from "../repositories/prisma-client.js";\nexport const x = [z, createPrismaClient];\n';
      expect(await restrictedImportErrors(code, filePath)).toHaveLength(0);
    },
  );
});
