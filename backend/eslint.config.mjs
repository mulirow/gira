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
    // Business rules must not depend on the HTTP contract, the framework, the database client or
    // repositories/ (they use the ports in domain/). Type imports are blocked too (no allowTypeImports).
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
              group: ["**/repositories/**"],
              message: "Services and policies depend on the ports in domain/, never on repositories/ (not even types).",
            },
          ],
        },
      ],
    },
  },
  {
    // Controllers translate HTTP to service calls: no persistence, not even types.
    files: ["src/controllers/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/repositories/**", "**/generated/**", "@prisma/*"],
              message: "Controllers must not import repositories/, the Prisma client or its generated types.",
            },
          ],
        },
      ],
    },
  },
  {
    // domain/ is the bottom layer: only imports between its own files (./x.js) and no framework or driver.
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["zod", "fastify", "pg"].map((name) => ({
            name,
            message: "domain/ must not import zod, Fastify or pg.",
          })),
          patterns: [
            {
              group: ["../*", "zod/*", "fastify-*", "@fastify/*", "@prisma/*", "pg/*", "better-auth*", "**/generated/**"],
              message: "domain/ only imports from its own files and has no framework, driver or other layer.",
            },
          ],
        },
      ],
    },
  },
]);
