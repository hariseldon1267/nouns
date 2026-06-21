import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false, // Run tests serially (important for shared backend)
  forbidOnly: !!process.env.CI,
  retries: 1, // Retry failed tests once
  workers: 1, // Run one browser at a time (shared backend can't handle parallel)
  reporter: "html",
  timeout: 60000, // 60s per test
  use: {
    baseURL: "http://localhost:8081", // Expo web (React Native Web) build
    trace: "on-first-retry",
    actionTimeout: 15000 // 15s for each action (click, fill, etc)
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] }
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] }
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] }
    }
  ]
})
