// LOAD TEST: ramp up to a "normal busy day" of concurrent players, hold, ramp down.
//
// Closed model: a fixed number of VUs, each looping its session with think time.
// Throughput follows from how fast the server answers. The question it answers:
// at the load we expect, do we meet our latency/error targets?
//
//   k6 run k6/load.js                 (default peak: 30 VUs, ~3.5 minutes)
//   k6 run -e PEAK=50 k6/load.js      (bigger peak)
//
// Sized for a 14 GB dev machine that also runs the server: 30 VUs with think
// time is light for k6 (a few MB each) and enough to see the shape of things.

import { login, seedUsers } from "./lib/config.js"
import { lobbySession } from "./lib/journey.js"

const PEAK = Number(__ENV.PEAK || 30)
const MAX_VUS = 100 // hard ceiling, whatever PEAK says
if (PEAK > MAX_VUS) throw new Error(`PEAK=${PEAK} is above the ${MAX_VUS}-VU ceiling for this machine`)

export const options = {
  scenarios: {
    players: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: Math.ceil(PEAK / 3) }, // warm up
        { duration: "30s", target: PEAK }, // ramp to peak
        { duration: "2m", target: PEAK }, // hold: the part to judge
        { duration: "30s", target: 0 } // ramp down
      ],
      gracefulRampDown: "10s"
    }
  },
  thresholds: {
    http_req_failed: ["rate<0.01"], // under 1% errors
    checks: ["rate>0.99"],
    http_req_duration: ["p(95)<300", "p(99)<800"],
    // Per-endpoint threshold: login is slow on purpose (bcrypt), so it gets its own budget.
    "http_req_duration{name:POST /login}": ["p(95)<1000"]
  }
}

export function setup() {
  return { users: seedUsers(PEAK, "load") }
}

let tokens = null

export default function (data) {
  // Each VU logs in once with its own account, then loops lobby sessions, like
  // a player who stays in the app. __VU is 1-based.
  if (!tokens) tokens = login(data.users[(__VU - 1) % data.users.length])
  if (!tokens) return
  tokens = lobbySession(tokens)
}
