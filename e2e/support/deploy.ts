import { spawn, type ChildProcess } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { createServer } from "node:net"
import os from "node:os"
import path from "node:path"

import { E2E_PORT, EXTERNAL_STACK } from "../env"

// A deploy, as the server sees it: a new backend process with nothing in
// memory, on the same database. The stack's own backend serves every test of
// both workers, so it can't be restarted mid-run; instead this starts a second
// one on the stack's database (e2e/stack/start-stack.mts leaves what it needs
// in a file) and the spec points a browser at it. Cookies don't depend on the
// port, so a browser's refresh cookie for the stack works there too.

const STACK_INFO = path.join(os.tmpdir(), `wordy-e2e-stack-${E2E_PORT}.json`)

// Only with the stack Playwright boots (not with E2E_BASE_URL servers).
export const canDeploy = !EXTERNAL_STACK && existsSync(STACK_INFO)

export interface DeployedBackend {
  url: string
  stop(): Promise<void>
}

// A port nobody listens on, from the OS. Not a fixed one: with two workers (or
// --repeat-each) two specs may deploy at once, and a fixed port would hand one
// of them the other's backend.
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once("error", reject)
    server.listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
}

export async function deployFreshBackend(): Promise<DeployedBackend> {
  const port = await freePort()
  const { backendDir, env } = JSON.parse(readFileSync(STACK_INFO, "utf8")) as {
    backendDir: string
    env: Record<string, string>
  }
  const child: ChildProcess = spawn(process.execPath, ["dist/src/server.js"], {
    cwd: backendDir,
    stdio: "ignore",
    env: { ...process.env, ...env, PORT: String(port) }
  })
  const url = `http://localhost:${port}`
  const stop = () =>
    new Promise<void>((resolve) => {
      if (child.exitCode !== null) return resolve()
      child.once("exit", () => resolve())
      child.kill("SIGTERM")
    })

  // Ready when it serves the login page (as the stack's own readiness check).
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`fresh backend exited (code ${child.exitCode})`)
    try {
      if ((await fetch(`${url}/login`)).ok) return { url, stop }
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  await stop()
  throw new Error("fresh backend did not start within 30 s")
}
