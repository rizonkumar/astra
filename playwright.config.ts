import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end specs run against an app that is already up (Next on :3000 with
 * Convex and Inngest behind it, e.g. `npm run dev:local`). Set BASE_URL to
 * point elsewhere. Playwright only starts `npm run dev` itself when
 * E2E_START_SERVER=1. Specs that need a live model run are skipped unless
 * E2E_OLLAMA=1.
 */
const baseURL = process.env.BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // The specs share one local user and backend; keep them in step.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  ...(process.env.E2E_START_SERVER === "1" && {
    webServer: {
      command: "npm run dev",
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  }),
});
