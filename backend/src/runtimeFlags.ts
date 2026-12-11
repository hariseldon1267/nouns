// Runtime switches read from the environment. Kept in one place (and pure, taking
// the env as an argument) so they're easy to reason about and unit-test.

type Env = Record<string, string | undefined>

// The /api/test/* endpoints let anyone seed/delete users, rewrite game state and
// read every live game. They exist only for the e2e suite, so they are strictly
// opt-in (ENABLE_TEST_ROUTES=true) and can never be switched on in production.
export function testRoutesEnabled(env: Env = process.env): boolean {
  return env.ENABLE_TEST_ROUTES === "true" && env.NODE_ENV !== "production"
}

// Whether this server also serves the Expo web static export (mobile/dist).
// Production always does; the e2e stack opts in with SERVE_WEB=true so tests run
// against the same build + same-origin setup as production.
export function serveWebEnabled(env: Env = process.env): boolean {
  return env.NODE_ENV === "production" || env.SERVE_WEB === "true"
}
