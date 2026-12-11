// Where the suite points. By default Playwright boots its own isolated stack
// (e2e/stack/start-stack.mts) on E2E_PORT, serving the web app and API from one
// origin, exactly like production.
//
// To run against servers you started yourself instead (e.g. the Expo dev server
// while iterating on UI), set E2E_BASE_URL (and E2E_API_URL if the API lives on
// another origin) — Playwright then starts nothing:
//   E2E_BASE_URL=http://localhost:8081 E2E_API_URL=http://localhost:4000 npm run test:e2e
// That backend must be started with ENABLE_TEST_ROUTES=true.
export const E2E_PORT = process.env.E2E_PORT ?? "4100"
export const EXTERNAL_STACK = !!process.env.E2E_BASE_URL
export const BASE_URL = process.env.E2E_BASE_URL ?? `http://localhost:${E2E_PORT}`
export const API_URL = process.env.E2E_API_URL ?? BASE_URL
