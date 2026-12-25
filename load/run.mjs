// Runs one load test and saves its report under load/reports/, so every run
// leaves something to check afterwards (not just terminal output).
//
//   node run.mjs k6 <smoke|load|stress-login> [extra k6 args, e.g. -e PEAK=50]
//   node run.mjs art <match|lobby> [extra artillery args]
//
// Output, named <test>-<YYYY-MM-DD_HHMMSS>:
//   k6:  .html  k6 web dashboard export: charts of latency, throughput, VUs
//               and errors over time, plus the threshold results
//        .json  end-of-test summary (--summary-export): every metric's
//               avg/min/med/max/p90/p95 and the threshold pass/fail
//   art: .json  full Artillery log: the summary plus one block per 10 s
//               period ("intermediate"), which is where trends show
//        .html  rendered from that JSON by artillery/report.mjs (Artillery 2
//               dropped its own `report` command for its cloud service)
//
// The exit code is the test's own: non-zero when a threshold/condition fails.

import { spawnSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPORTS = path.join(HERE, "reports")
const ARTILLERY_TESTS = { match: "artillery/matchmaking.yml", lobby: "artillery/lobby-presence.yml" }
const K6_TESTS = ["smoke", "load", "stress-login"]

const [tool, test, ...extra] = process.argv.slice(2)
const now = new Date()
const pad = (n) => String(n).padStart(2, "0")
// Local time, so the name matches the clock on the wall.
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
// Overrides like `-e MAX_RATE=150` go into the name, so variants are told apart.
const tag = extra
  .filter((a) => a.includes("="))
  .map((a) => "-" + a.replace(/[^A-Za-z0-9]/g, ""))
  .join("")
const base = path.join(REPORTS, `${tool === "art" ? "art-" : "k6-"}${test}${tag}-${stamp}`)
mkdirSync(REPORTS, { recursive: true })

function run(cmd, args, env = {}) {
  const res = spawnSync(cmd, args, { cwd: HERE, stdio: "inherit", env: { ...process.env, ...env } })
  if (res.error) throw res.error
  return res.status ?? 1
}

let status
if (tool === "k6" && K6_TESTS.includes(test)) {
  status = run("k6", ["run", "--summary-export", `${base}.json`, ...extra, `k6/${test}.js`], {
    K6_WEB_DASHBOARD: "true",
    K6_WEB_DASHBOARD_EXPORT: `${base}.html`,
    K6_WEB_DASHBOARD_OPEN: "false",
    K6_WEB_DASHBOARD_PERIOD: test === "smoke" ? "2s" : "5s" // chart resolution
  })
} else if (tool === "art" && ARTILLERY_TESTS[test]) {
  const env = { ARTILLERY_DISABLE_TELEMETRY: "true" }
  status = run("npx", ["artillery", "run", "--output", `${base}.json`, ...extra, ARTILLERY_TESTS[test]], env)
  run(process.execPath, ["artillery/report.mjs", `${base}.json`, `${base}.html`])
} else {
  console.error("usage: node run.mjs k6 <smoke|load|stress-login> | art <match|lobby> [extra args]")
  process.exit(2)
}

console.log(`\nreports: ${path.relative(process.cwd(), base)}.{html,json}`)
process.exit(status)
