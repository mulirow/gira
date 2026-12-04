import { defineConfig } from "prisma/config";

// Schema and migrations live in the repository root until the Next app is removed.
export default defineConfig({
  schema: "../prisma/schema.prisma",
  migrations: {
    path: "../prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
