import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3130";
if (!process.env.GIRA_TEST_DATABASE_URL || process.env.DATABASE_URL !== process.env.GIRA_TEST_DATABASE_URL) {
  throw new Error("Execute npm run test:e2e para iniciar o banco de teste.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL, browserName: "chromium", timezoneId: "UTC" },
  webServer: {
    command: "npm run build && npm run start -- --hostname 127.0.0.1 --port 3130",
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
