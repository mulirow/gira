import { defineConfig } from "@playwright/test";
import { loadE2eEnv } from "./support/env.ts";

const { apiPort, webPort } = loadE2eEnv();
const origin = `http://localhost:${webPort}`;
const { DATABASE_URL, BETTER_AUTH_SECRET, SMTP_HOST, SMTP_PORT } = process.env;
if (!DATABASE_URL || !BETTER_AUTH_SECRET || !SMTP_HOST || !SMTP_PORT) {
  throw new Error("Run `npm run test:e2e`: it starts the disposable database and sets the environment.");
}

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  reporter: [["dot"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  use: { baseURL: origin, browserName: "chromium", timezoneId: "America/Recife", locale: "pt-BR", trace: "retain-on-failure" },
  projects: [
    { name: "mobile", testIgnore: /exclusive\.spec\.ts/, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "desktop", testIgnore: /exclusive\.spec\.ts/, use: { viewport: { width: 1280, height: 800 } } },
    // Tests that need the whole database to themselves (e.g. "only one admin") run alone, after everything else.
    {
      name: "exclusive-mobile",
      testMatch: /exclusive\.spec\.ts/,
      dependencies: ["mobile", "desktop"],
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
    { name: "exclusive-desktop", testMatch: /exclusive\.spec\.ts/, dependencies: ["exclusive-mobile"], use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: [
    {
      command: "node ../backend/dist/server.js",
      url: `http://127.0.0.1:${apiPort}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: "test",
        HOST: "127.0.0.1",
        PORT: String(apiPort),
        LOG_LEVEL: "warn",
        DATABASE_URL,
        BETTER_AUTH_SECRET,
        BETTER_AUTH_URL: origin,
        FRONTEND_URL: origin,
        // The Vite preview proxy reaches the API from 127.0.0.1.
        TRUST_PROXY: "loopback",
        GOOGLE_CLIENT_ID: "e2e.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "e2e-not-a-real-secret",
        // The disposable Mailpit started by run-e2e.mjs.
        SMTP_HOST,
        SMTP_PORT,
        SMTP_SECURE: "false",
        SMTP_USER: "",
        SMTP_PASSWORD: "",
        MAIL_FROM: "Gira <nao-responda@gira.local>",
      },
    },
    {
      command: `npm run build -w frontend && npm run preview -w frontend`,
      cwd: "..",
      url: `${origin}/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { GIRA_PREVIEW_PORT: String(webPort), GIRA_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}` },
    },
  ],
});
