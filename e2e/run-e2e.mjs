// Runs the Playwright suite against a disposable Postgres (Testcontainers) with the real migrations.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { GenericContainer, Wait } from "testcontainers";
import { loadE2eEnv } from "./support/env.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
let container;
let mailpit;

// Mailpit collects the e-mails of the run. Its ports are published on 127.0.0.1 only (random host ports).
class LoopbackContainer extends GenericContainer {
  async beforeContainerCreated() {
    for (const port of Object.keys(this.hostConfig.PortBindings ?? {})) {
      this.hostConfig.PortBindings[port] = [{ HostIp: "127.0.0.1", HostPort: "0" }];
    }
  }
}

let status = 1;

try {
  // Fail fast, before starting the database, when e2e/.env or a port is missing (the error names only the key).
  loadE2eEnv();
  container = await new PostgreSqlContainer("postgres:16").withDatabase("gira_e2e").start();
  mailpit = await new LoopbackContainer("axllent/mailpit:v1.34.1")
    .withExposedPorts(1025, 8025)
    .withWaitStrategy(Wait.forHttp("/readyz", 8025))
    .start();
  const env = {
    ...process.env,
    DATABASE_URL: container.getConnectionUri(),
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(mailpit.getMappedPort(1025)),
    MAILPIT_API_URL: `http://127.0.0.1:${mailpit.getMappedPort(8025)}`,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  };
  execFileSync(npm, ["run", "db:migrate", "-w", "backend"], { cwd: root, env, stdio: "inherit" });
  execFileSync(npm, ["run", "build", "-w", "backend"], { cwd: root, env, stdio: "inherit" });
  const result = spawnSync("npx", ["playwright", "test", ...process.argv.slice(2)], {
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    env,
    stdio: "inherit",
  });
  status = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  await mailpit?.stop();
  await container?.stop();
}
process.exit(status);
