import { defineConfig, devices } from "@playwright/test"

import { BASE_URL, E2E_PORT, EXTERNAL_STACK } from "./e2e/env"

const CI = !!process.env.CI
const MATCHMAKING_SPEC = /matchmaking\.spec\.ts/

export default defineConfig({
  testDir: "./e2e",
  // Every test creates its own unique users (support/test.ts), so tests run in
  // parallel. The one global resource is the Find Match queue — see projects.
  // Two workers is stable (verified with --repeat-each). At 4, rare WebKit
  // flakes remain (a press in the lobby list that does nothing, ~1 in 360 runs)
  // and the load makes a dev machine unusable, so it stays at 2.
  fullyParallel: true,
  workers: 2,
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
        // Backend logs are noisy; set E2E_STACK_LOGS=1 to see them.
        stdout: process.env.E2E_STACK_LOGS ? "pipe" : "ignore",
        gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 }
      },

  // Find Match uses one server-wide queue, so concurrent searches from different
  // tests would match each other's players. Its spec runs serially and only on
  // Chromium: matchmaking is server logic, and the other browsers already cover
  // the same UI through the remaining specs.
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testIgnore: MATCHMAKING_SPEC },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testIgnore: MATCHMAKING_SPEC }
  ]
})
