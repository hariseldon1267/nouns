// Shared settings and helpers for the k6 scripts.
//
// k6 runs JavaScript in its own Go runtime (not Node), so: no npm packages, no
// `require`, only ES modules and k6's built-in modules (k6/http, k6/check, ...).

import http from "k6/http"
import { check, fail } from "k6"

// The isolated load stack (`npm run stack` in load/) listens on 4200, so a load
// run never collides with an e2e stack on 4100 or your dev backend on 4000.
export const BASE_URL = __ENV.BASE_URL || "http://localhost:4200"

// Safety catch: load tests hammer whatever they point at. Refuse anything but
// this machine unless explicitly overridden.
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE_URL) && __ENV.ALLOW_REMOTE !== "1") {
  throw new Error(`Refusing to load-test ${BASE_URL}: local targets only (set ALLOW_REMOTE=1 to override)`)
}

export const PASSWORD = "password123"
const JSON_HEADERS = { "Content-Type": "application/json" }

// Seeds `count` users through the test-only /api/test/seedUser route (the load
// stack runs with ENABLE_TEST_ROUTES=true). Called from setup(), which runs once
// before any VU starts; its return value is handed to every VU.
export function seedUsers(count, prefix = "load") {
  const run = Math.random().toString(36).slice(2, 6) // unique per run: no clashes on reruns
  const users = []
  for (let i = 0; i < count; i++) {
    const userName = `${prefix}_${run}_${i}`
    const email = `${userName}@load.test`
    const res = http.post(
      `${BASE_URL}/api/test/seedUser`,
      JSON.stringify({ email, userName, password: PASSWORD }),
      { headers: JSON_HEADERS, tags: { name: "setup_seedUser" } }
    )
    if (res.status !== 200) fail(`seedUser failed (${res.status}): ${res.body}. Is the load stack running?`)
    users.push({ email, userName })
  }
  return users
}

// The scripts act like the native app: `X-Client: native` makes the server
// return the refresh token in the body (web clients only get the httpOnly
// cookie), and they send it back in the body.
export const NATIVE_HEADERS = { ...JSON_HEADERS, "X-Client": "native" }

// POST /login → { accessToken, refreshToken }. `tags.name` groups the request
// under a readable name in the results instead of its raw URL.
export function login(user) {
  const res = http.post(`${BASE_URL}/login`, JSON.stringify({ email: user.email, password: PASSWORD }), {
    headers: NATIVE_HEADERS,
    tags: { name: "POST /login" }
  })
  const ok = check(res, {
    "login: status 200": (r) => r.status === 200,
    "login: got access token": (r) => !!r.json("accessToken")
  })
  return ok ? { accessToken: res.json("accessToken"), refreshToken: res.json("refreshToken") } : null
}

export function authHeaders(accessToken) {
  return { headers: { ...JSON_HEADERS, Authorization: `Bearer ${accessToken}` } }
}

export { JSON_HEADERS }
