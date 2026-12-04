import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

async function messages(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result?.messages.filter((message) => message.ruleId === "no-restricted-imports") ?? [];
}

const forbidden = [
  'import { z } from "zod";',
  'import { z } from "zod/v4";',
  'import Fastify from "fastify";',
  'import type { FastifyRequest } from "fastify";',
  'import { serializerCompiler } from "fastify-type-provider-zod";',
  'import cors from "@fastify/cors";',
  'import { errorResponseSchema } from "../schemas/common.js";',
  'import { PrismaClient } from "../generated/prisma/client.js";',
  'import { PrismaPg } from "@prisma/adapter-pg";',
  'import { Pool } from "pg";',
  'import { betterAuth } from "better-auth";',
  'import { prismaAdapter } from "better-auth/adapters/prisma";',
];

describe("services and policies architecture lint", () => {
  it.each(["src/services/x.ts", "src/policies/x.ts"])("blocks forbidden imports in %s", async (file) => {
    for (const statement of forbidden) {
      expect(await messages(file, `${statement}\nexport const x = 1;\n`), statement).not.toHaveLength(0);
    }
  });

  it("allows type imports from repositories in services", async () => {
    const code = 'import type { UserProfile } from "../repositories/user-repository.js";\nexport type X = UserProfile;\n';
    expect(await messages("src/services/x.ts", code)).toHaveLength(0);
  });

  it("does not restrict routes, which own the HTTP contract", async () => {
    const code = 'import { z } from "zod";\nexport const x = z.string();\n';
    expect(await messages("src/routes/x.ts", code)).toHaveLength(0);
  });
});
