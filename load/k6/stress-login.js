// STRESS TEST: push POST /login past its limit and watch where it breaks.
//
// Open model (arrival rate): k6 starts N logins per second no matter how slow
// the server gets. That's how real traffic behaves (people don't wait for each
// other), and it exposes queueing: once arrivals outpace the server, latency
// climbs steadily instead of levelling off.
//
// Why login: every login runs bcrypt.compare (cost 10), deliberately slow CPU
// work on Node's libuv thread pool (4 threads by default). That makes it the
// endpoint with the lowest ceiling, so the breaking point is easy to find.
//
//   k6 run k6/stress-login.js
//   k6 run -e MAX_RATE=60 k6/stress-login.js
//
// Kept bounded for this machine: at most MAX_RATE logins/s (default 80) and 60
// VUs. When k6 runs out of VUs it drops iterations and reports them as
// `dropped_iterations`: a sign the server can't keep up, not a k6 bug.

import { check } from "k6"
import { login, seedUsers } from "./lib/config.js"

const MAX_RATE = Number(__ENV.MAX_RATE || 80)
if (MAX_RATE > 150) throw new Error("MAX_RATE above 150/s is more than this machine should take")

export const options = {
  scenarios: {
    logins: {
      executor: "ramping-arrival-rate",
      startRate: 5,
      timeUnit: "1s",
      preAllocatedVUs: 20,
      maxVUs: 60,
      stages: [
        { duration: "30s", target: Math.round(MAX_RATE / 4) },
        { duration: "30s", target: Math.round(MAX_RATE / 2) },
        { duration: "30s", target: MAX_RATE },
        { duration: "30s", target: MAX_RATE }, // hold at the top
        { duration: "15s", target: 0 }
      ]
    }
  },
  thresholds: {
    // Expected to fail near the top: the point is to see *where*.
    "http_req_duration{name:POST /login}": ["p(95)<500"],
    http_req_failed: ["rate<0.01"]
  }
}

export function setup() {
  return { users: seedUsers(20, "stress") }
}

export default function (data) {
  const user = data.users[Math.floor(Math.random() * data.users.length)]
  check(login(user), { "logged in": (t) => t !== null })
}
