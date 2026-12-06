import { defineConfig } from "@playwright/test";

const apiPort = 3133;
const webPort = 4173;
const origin = `http://127.0.0.1:${webPort}`;
const { DATABASE_URL, BETTER_AUTH_SECRET } = process.env;
if (!DATABASE_URL || !BETTER_AUTH_SECRET) {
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
    { name: "mobile", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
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
        GOOGLE_CLIENT_ID: "e2e.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "e2e-not-a-real-secret",
      },
    },
    {
      command: `npm run build -w frontend && npm run preview -w frontend -- --host 127.0.0.1 --port ${webPort} --strictPort`,
      cwd: "..",
      url: `${origin}/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { GIRA_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}` },
    },
  ],
});
