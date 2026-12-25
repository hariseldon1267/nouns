// Boots a fresh, isolated stack for the e2e suite and keeps it running until it is
// told to stop. Playwright launches it via `webServer` in playwright.config.ts (or
// run it yourself: `npm run e2e:stack`).
//
//   1. Builds the Expo web app (`expo export -p web` → mobile/dist), the same
//      static bundle production serves. Skip with E2E_SKIP_WEB_BUILD=1.
//   2. Starts a throwaway in-memory MongoDB (mongodb-memory-server) — never your
//      dev database — and seeds the word dictionary from e2e/data.
//   3. Compiles the backend (`tsc` → backend/dist) and runs the compiled server,
//      exactly as production does, against that database: serving the web build
//      same-origin with the test-only /api/test/* routes switched on.
//
// Everything is torn down on SIGINT/SIGTERM, or if the backend dies.

import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { gunzipSync } from "node:zlib"

import { MongoMemoryServer } from "mongodb-memory-server"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const BACKEND = path.join(ROOT, "backend")
const MOBILE = path.join(ROOT, "mobile")
const PORT = process.env.E2E_PORT ?? "4100"
const DB_NAME = "wordy-e2e"

const log = (msg: string) => console.log(`[e2e-stack] ${msg}`)

// What a spec needs to start another backend on this stack's database (a
// "deploy": a fresh process, nothing in memory). Read by e2e/support/deploy.ts.
const STACK_INFO = path.join(os.tmpdir(), `wordy-e2e-stack-${PORT}.json`)

let mongo: MongoMemoryServer | undefined
let backend: ChildProcess | undefined
let stopping = false

async function stop(code: number) {
  if (stopping) return
  stopping = true
  log("stopping…")
  // The backend saves its running games on SIGTERM (a clean shutdown), so the
  // database goes only once it has exited (it gives itself 10 s at most).
  const exited =
    backend && backend.exitCode === null ? new Promise((resolve) => backend!.once("exit", resolve)) : Promise.resolve()
  backend?.kill("SIGTERM")
  rmSync(STACK_INFO, { force: true })
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 8_000))])
  await mongo?.stop()
  process.exit(code)
}
process.on("SIGINT", () => void stop(0))
process.on("SIGTERM", () => void stop(0))

function buildWeb() {
  if (process.env.E2E_SKIP_WEB_BUILD === "1") {
    log("skipping web build (E2E_SKIP_WEB_BUILD=1) — using existing mobile/dist")
    return
  }
  log("building web app (expo export -p web)…")
  // EXPO_PUBLIC_API_URL must be unset so the bundle calls its own origin.
  const env = { ...process.env, EXPO_PUBLIC_API_URL: "", CI: "1" }
  const res = spawnSync("npx", ["expo", "export", "-p", "web"], { cwd: MOBILE, env, stdio: "inherit" })
  if (res.status !== 0) throw new Error(`expo export failed (exit ${res.status})`)
}

// Compile the backend the way production does (`npm run build` = tsc). This also
// type-checks it, so a type error fails the stack, as it would fail a deploy.
function buildBackend() {
  log("building backend (tsc)…")
  const res = spawnSync(path.join(BACKEND, "node_modules/.bin/tsc"), { cwd: BACKEND, stdio: "inherit" })
  if (res.status !== 0) throw new Error(`backend build failed (exit ${res.status})`)
}

async function seedDictionary(uri: string) {
  // Use the backend's own mongoose install, so there's one driver version.
  const requireFromBackend = createRequire(path.join(BACKEND, "package.json"))
  const mongoose = requireFromBackend("mongoose")
  const conn = await mongoose.createConnection(uri).asPromise()
  const entries: [string, string][] = JSON.parse(
    gunzipSync(readFileSync(path.join(ROOT, "e2e/data/dictionary.json.gz"))).toString("utf8")
  )
  const words = conn.collection("words")
  const BATCH = 5000
  for (let i = 0; i < entries.length; i += BATCH) {
    await words.insertMany(entries.slice(i, i + BATCH).map(([word, description]) => ({ word, description })))
  }
  await words.createIndex({ word: 1 })
  await conn.close()
  log(`seeded ${entries.length} dictionary words`)
}

async function main() {
  buildWeb()
  buildBackend()

  mongo = await MongoMemoryServer.create()
  const uri = mongo.getUri(DB_NAME)
  log(`in-memory MongoDB at ${uri}`)
  await seedDictionary(uri)

  const backendEnv = {
    NODE_ENV: "test",
    PORT,
    MONGODB_URI: uri,
    ENABLE_TEST_ROUTES: "true",
    SERVE_WEB: "true",
    WEB_ROOT: path.join(MOBILE, "dist"),
    JWT_ACCESS_SECRET: "e2e-access-secret",
    JWT_REFRESH_SECRET: "e2e-refresh-secret"
  }
  writeFileSync(STACK_INFO, JSON.stringify({ backendDir: BACKEND, env: backendEnv }))
  backend = spawn(process.execPath, ["dist/src/server.js"], {
    cwd: BACKEND,
    stdio: "inherit",
    env: { ...process.env, ...backendEnv }
  })
  backend.on("exit", (code) => {
    if (!stopping) {
      log(`backend exited unexpectedly (code ${code})`)
      void stop(1)
    }
  })
  log(`backend starting on http://localhost:${PORT}`)
}

main().catch((err) => {
  console.error("[e2e-stack] failed to start:", err)
  void stop(1)
})
