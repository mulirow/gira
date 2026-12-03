import { buildApp } from "../../src/app.js";
import type { Env } from "../../src/config/env.js";

export const testEnv: Env = { NODE_ENV: "test", HOST: "127.0.0.1", PORT: 3333, LOG_LEVEL: "fatal" };

export function buildTestApp() {
  return buildApp(testEnv);
}
