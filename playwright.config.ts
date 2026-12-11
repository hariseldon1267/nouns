import { defineConfig, devices } from "@playwright/test"

import { BASE_URL, E2E_PORT, EXTERNAL_STACK } from "./e2e/env"

const CI = !!process.env.CI

export default defineConfig({
  testDir: "./e2e",
  // Specs share one backend whose matchmaking queue and online-user list are
  // global, and they reuse the same seeded accounts — so they run one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  // Retries only in CI: locally a flaky test should fail loudly, not pass on retry.
  retries: CI ? 2 : 0,
  reporter: CI
    ? [["github"], ["list"], ["html", { open: "never" }], ["junit", { outputFile: "test-results/junit.xml" }]]
    : [["list"], ["html", { open: "never" }]],
  timeout: 60_000,
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 15_000
  },

  // Fresh isolated stack: in-memory MongoDB + backend serving the production web
  // build. Skipped when E2E_BASE_URL points at servers you started yourself.
  webServer: EXTERNAL_STACK
    ? undefined
    : {
        command: "node e2e/stack/start-stack.mts",
        url: `${BASE_URL}/login`,
        env: { E2E_PORT },
        // Locally, reuse a stack left running by `npm run e2e:stack` for fast reruns.
        reuseExistingServer: !CI,
        timeout: 300_000, // includes the Expo web export
        stdout: "pipe",
        gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 }
      },

  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } }
  ]
})
