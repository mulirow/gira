import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

const suite = process.argv[2];
const suites = {
  integration: ["vitest", "run", "tests/integration"],
  e2e: ["playwright", "test"],
  coverage: ["vitest", "run", "--coverage"],
};
if (!Object.hasOwn(suites, suite)) {
  throw new Error("Escolha a suíte integration, e2e ou coverage.");
}

const npmCli = process.env.npm_execpath;
if (!npmCli) {
  throw new Error("Execute a suíte pelo script npm.");
}

const project = `gira-test-${randomUUID()}`;
const password = randomBytes(32).toString("hex");
const compose = ["compose", "--file", "tests/compose.yaml", "--project-name", project];
const env = { ...process.env, GIRA_TEST_DB_PASSWORD: password };

try {
  execFileSync("docker", [...compose, "up", "-d", "--wait", "--wait-timeout", "60"], { env, stdio: "inherit" });
  const address = execFileSync("docker", [...compose, "port", "db", "5432"], { env, encoding: "utf8" }).trim();
  const databaseUrl = `postgresql://postgres:${password}@${address}/gira_test`;
  const testEnv = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    DIRECT_URL: databaseUrl,
    GIRA_TEST_DATABASE_URL: databaseUrl,
    BETTER_AUTH_URL: "http://127.0.0.1:3130",
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    GOOGLE_CLIENT_ID: "gira-test.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "gira-test",
    NEXT_TELEMETRY_DISABLED: "1",
    TZ: "UTC",
  };
  const npmOptions = { env: testEnv, stdio: "inherit" };

  execFileSync(process.execPath, [npmCli, "run", "db:generate"], npmOptions);
  execFileSync(process.execPath, [npmCli, "run", "db:migrate"], npmOptions);
  const result = spawnSync(process.execPath, [npmCli, "exec", "--", ...suites[suite]], npmOptions);
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  execFileSync("docker", [...compose, "down", "--volumes"], { env, stdio: "inherit" });
}
