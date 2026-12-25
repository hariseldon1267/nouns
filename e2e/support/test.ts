import { test as base, expect, type BrowserContext } from "@playwright/test"

import { API_URL } from "../env"
import { TestApi } from "./api"
import { takeCspViolations, watchCsp } from "./csp"
import { stopAllDeployed } from "./deploy"
import { Player } from "./player"
import { Visitor } from "./visitor"

export interface PlayerOptions {
  // Starting rating for a seeded user (default 1000).
  rating?: number
  // Seed the user as an admin.
  admin?: boolean
  // Country the backend sees for this browser (via Cloudflare's cf-ipcountry
  // header). Implies registering through the public endpoint, where country
  // detection happens, rather than seeding.
  country?: string
}

export interface Players {
  // A fresh, unique, logged-in user in their own browser context. `label` only
  // makes names readable in reports (e.g. "alice" → "alice_k3x9q").
  create(label: string, opts?: PlayerOptions): Promise<Player>
  // A fresh browser context with nobody logged in, on no page yet.
  visitor(): Promise<Visitor>
}

interface Fixtures {
  api: TestApi
  players: Players
  // Not used by specs: stops backends a test started with deployFreshBackend()
  // and left running (a timed-out test never reaches its `finally`).
  stopDeployedBackends: void
}

export const test = base.extend<Fixtures>({
  stopDeployedBackends: [
    async ({}, use) => {
      await use()
      await stopAllDeployed()
    },
    { auto: true }
  ],

  api: async ({ playwright }, use) => {
    const request = await playwright.request.newContext({ baseURL: API_URL })
    await use(new TestApi(request))
    await request.dispose()
  },

  // Every context a test creates is closed afterwards — including when it fails.
  // A test whose pages saw a CSP violation fails (see csp.ts).
  players: async ({ browser, api }, use) => {
    const contexts: BrowserContext[] = []

    await use({
      async create(label, opts = {}) {
        const context = await browser.newContext(
          opts.country ? { extraHTTPHeaders: { "cf-ipcountry": opts.country } } : {}
        )
        contexts.push(context)
        await watchCsp(context)

        const user = opts.country ? await api.register(context, label) : await api.seedUser(label, opts)

        // Skip the login UI: the web app boots authenticated from the httpOnly
        // refresh cookie, which signIn puts into this context's cookie jar.
        await api.signIn(context, user)

        return new Player(user, context, await context.newPage())
      },

      async visitor() {
        const context = await browser.newContext()
        contexts.push(context)
        await watchCsp(context)
        return new Visitor(context, await context.newPage())
      }
    })

    // Read before closing: closing drops the pages (and late reports).
    const violations = contexts.flatMap((context) => takeCspViolations(context))
    await Promise.all(contexts.map((context) => context.close()))
    expect(violations, "Content-Security-Policy violations on the test's pages").toEqual([])
  }
})

export { expect }
