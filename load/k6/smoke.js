// SMOKE TEST: 1 virtual user for 30 seconds.
//
// Not a load test yet: it proves the script and the system work at all, and
// gives a baseline (how fast is each endpoint with nobody else around?). Run it
// before every bigger test; if smoke fails, the load numbers mean nothing.
//
//   k6 run k6/smoke.js        (from load/, with `npm run stack` running)

import { login, seedUsers } from "./lib/config.js"
import { lobbySession } from "./lib/journey.js"

export const options = {
  vus: 1,
  duration: "30s",
  // Thresholds turn a run into pass/fail (k6 exits non-zero when one breaks),
  // which is what lets a load test gate CI.
  thresholds: {
    http_req_failed: ["rate==0"], // smoke: not a single failed request
    checks: ["rate==1"],
    http_req_duration: ["p(95)<200"] // one user on localhost should be fast
  }
}

export function setup() {
  return { users: seedUsers(1, "smoke") }
}

let tokens = null // per-VU state: module-level variables live as long as the VU

export default function (data) {
  if (!tokens) tokens = login(data.users[0])
  if (!tokens) return
  tokens = lobbySession(tokens)
}
