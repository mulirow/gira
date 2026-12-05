import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    testDatabaseUrl: string;
    testDatabaseName: string;
  }
}

const backendDir = fileURLToPath(new URL("../..", import.meta.url));

// Disposable Postgres (same image as compose) with the real migrations applied.
// The URL only reaches the tests through provide()/inject(), never through process.env.
export default async function setup(project: TestProject) {
  const databaseName = `gira_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const container = await new PostgreSqlContainer("postgres:16").withDatabase(databaseName).start();
  const url = container.getConnectionUri();

  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: backendDir,
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });

  project.provide("testDatabaseUrl", url);
  project.provide("testDatabaseName", databaseName);

  return async () => {
    await container.stop();
  };
}
