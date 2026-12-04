import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores(["dist/**", "src/generated/**"]),
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    // Business rules must not depend on the HTTP contract, the framework or the database client.
    // Type imports are blocked too (no allowTypeImports). Types from repositories/ stay allowed.
    files: ["src/services/**/*.ts", "src/policies/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["zod", "fastify", "pg"].map((name) => ({
            name,
            message: "Services and policies must not import zod, Fastify or pg.",
          })),
          patterns: [
            {
              group: ["zod/*", "fastify-*", "@fastify/*", "pg/*", "@prisma/*", "better-auth*", "**/schemas/**", "**/generated/**"],
              message: "Services and policies must not import the HTTP contract, Fastify, Prisma, pg or better-auth.",
            },
            {
              // Creating a client is the job of repositories/ and server.ts; the type may be named.
              group: ["**/repositories/prisma-client*"],
              allowTypeImports: true,
              message: "Services and policies must not import the Prisma client factory (only its type).",
            },
          ],
        },
      ],
    },
  },
]);
