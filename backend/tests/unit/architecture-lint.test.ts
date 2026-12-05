import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

// Runs the real eslint config over snippets: the architecture rules must actually block these imports.
const backendDir = fileURLToPath(new URL("../..", import.meta.url));
let eslint: ESLint;

beforeAll(() => {
  eslint = new ESLint({ cwd: backendDir });
});

async function restrictedImportErrors(code: string, filePath: string) {
  const [result] = await eslint.lintText(`${code}\nexport const x = 1;\n`, { filePath: `${backendDir}${filePath}` });
  return (result?.messages ?? []).filter((message) => message.ruleId === "no-restricted-imports");
}

const repositoryImports = [
  'import type { UserProfile } from "../repositories/user-repository.js";',
  'import { type UserProfile } from "../repositories/user-repository.js";',
  'import { createCoordinationRepository } from "../repositories/coordination-repository.js";',
  'import type { PrismaClient } from "../repositories/prisma-client.js";',
  'import { createPrismaClient } from "../repositories/prisma-client.js";',
  'import * as repository from "../repositories/user-repository.js";',
];
const prismaImports = [
  'import { PrismaClient } from "../generated/prisma/client.js";',
  'import type { PrismaClient } from "../generated/prisma/client.js";',
  'import { type Prisma } from "../generated/prisma/client.js";',
  'import { PrismaPg } from "@prisma/adapter-pg";',
  'import type { Prisma } from "@prisma/client";',
];

const serviceBlocked = [
  ...repositoryImports,
  ...prismaImports,
  'import { z } from "zod";',
  'import { z } from "zod/v4";',
  'import Fastify from "fastify";',
  'import type { FastifyRequest } from "fastify";',
  'import type { ZodTypeProvider } from "fastify-type-provider-zod";',
  'import { x } from "@fastify/swagger";',
  'import { errorResponseSchema } from "../schemas/common.js";',
  'import pg from "pg";',
  'import { Pool } from "pg/lib/pool";',
  'import { betterAuth } from "better-auth";',
];

const serviceAllowed = [
  'import type { CoordinationStore } from "../domain/coordination.js";',
  'import { type UserStore } from "../domain/user.js";',
  'import { fail, ok } from "../domain/outcome.js";',
  'import { DomainError } from "../lib/errors.js";',
  'import type { Actor } from "../policies/access-policy.js";',
];

describe.each(["src/services/example.ts", "src/policies/example.ts"])("lint rule in %s", (filePath) => {
  it.each(serviceBlocked)("blocks %s", async (code) => {
    expect(await restrictedImportErrors(code, filePath)).not.toHaveLength(0);
  });

  it.each(serviceAllowed)("allows %s", async (code) => {
    expect(await restrictedImportErrors(code, filePath)).toHaveLength(0);
  });
});

describe("controllers", () => {
  const blocked = [...repositoryImports, ...prismaImports];
  const allowed = [
    'import type { CoordinationView } from "../domain/coordination.js";',
    'import type { FastifyRequest } from "fastify";',
    'import { requireActor } from "../plugins/auth.js";',
    'import { getMe, type MeDeps } from "../services/me-service.js";',
    'import { DomainError } from "../lib/errors.js";',
  ];

  it.each(blocked)("blocks %s", async (code) => {
    expect(await restrictedImportErrors(code, "src/controllers/example.ts")).not.toHaveLength(0);
  });

  it.each(allowed)("allows %s", async (code) => {
    expect(await restrictedImportErrors(code, "src/controllers/example.ts")).toHaveLength(0);
  });
});

describe("domain", () => {
  const blocked = [
    'import { DomainError } from "../lib/errors.js";',
    'import { DomainError } from "../../lib/errors.js";',
    'import type { Actor } from "../policies/access-policy.js";',
    'import type { UserProfile } from "../repositories/user-repository.js";',
    'import { z } from "zod";',
    'import { z } from "zod/v4";',
    'import type { Prisma } from "@prisma/client";',
    'import { PrismaPg } from "@prisma/adapter-pg";',
    'import Fastify from "fastify";',
    'import type { ZodTypeProvider } from "fastify-type-provider-zod";',
    'import pg from "pg";',
    'import { betterAuth } from "better-auth";',
    'import { PrismaClient } from "../generated/prisma/client.js";',
    'import type { Prisma } from "../generated/prisma/client.js";',
  ];
  const allowed = [
    'import type { Outcome } from "./outcome.js";',
    'import { fail, ok } from "./outcome.js";',
    'import type { Person } from "./coordination.js";',
  ];

  it.each(blocked)("blocks %s", async (code) => {
    expect(await restrictedImportErrors(code, "src/domain/example.ts")).not.toHaveLength(0);
  });

  it.each(allowed)("allows %s", async (code) => {
    expect(await restrictedImportErrors(code, "src/domain/example.ts")).toHaveLength(0);
  });
});

describe("repositories may import domain types and the client", () => {
  it.each([
    'import type { CoordinationStore } from "../domain/coordination.js";',
    'import { fail, ok } from "../domain/outcome.js";',
    'import type { PrismaClient } from "./prisma-client.js";',
    'import type { Prisma } from "../generated/prisma/client.js";',
  ])("allows %s", async (code) => {
    expect(await restrictedImportErrors(code, "src/repositories/example.ts")).toHaveLength(0);
  });

  it("domain types are importable by service, controller and repository", async () => {
    const code = 'import type { CoordinationView } from "../domain/coordination.js";';
    for (const filePath of ["src/services/example.ts", "src/controllers/example.ts", "src/repositories/example.ts"]) {
      expect(await restrictedImportErrors(code, filePath), filePath).toHaveLength(0);
    }
  });
});

describe("routes and lib are unaffected", () => {
  it.each(["src/routes/example.ts", "src/lib/example.ts"])("the same imports are fine in %s", async (filePath) => {
    const code = 'import { z } from "zod";\nimport { createPrismaClient } from "../repositories/prisma-client.js";';
    expect(await restrictedImportErrors(code, filePath)).toHaveLength(0);
  });
});
