import { test as base, expect, type BrowserContext } from "@playwright/test"

import { API_URL } from "../env"
import { TestApi } from "./api"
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
}

export const test = base.extend<Fixtures>({
  api: async ({ playwright }, use) => {
    const request = await playwright.request.newContext({ baseURL: API_URL })
    await use(new TestApi(request))
    await request.dispose()
  },

  // Every context a test creates is closed afterwards — including when it fails.
  players: async ({ browser, api }, use) => {
    const contexts: BrowserContext[] = []

    await use({
      async create(label, opts = {}) {
        const context = await browser.newContext(
          opts.country ? { extraHTTPHeaders: { "cf-ipcountry": opts.country } } : {}
        )
        contexts.push(context)

        const user = opts.country ? await api.register(context, label) : await api.seedUser(label, opts)

        // Skip the login UI: the web app boots authenticated from a refresh
        // token in localStorage (key used by mobile/src/api/client.ts). Seed it
        // only if absent: the init script runs on every page load, and the app
        // rotates the token on use — re-seeding the original on a reload would
        // replay a rotated token, which the server treats as theft.
        const refreshToken = await api.refreshTokenFor(context, user)
        await context.addInitScript((token) => {
          try {
            if (!window.localStorage.getItem("refreshToken")) window.localStorage.setItem("refreshToken", token)
          } catch {
            // localStorage is unavailable on the initial about:blank — ignored.
          }
        }, refreshToken)

        return new Player(user, context, await context.newPage())
      },

      async visitor() {
        const context = await browser.newContext()
        contexts.push(context)
        return new Visitor(context, await context.newPage())
      }
    })

    await Promise.all(contexts.map((context) => context.close()))
  }
})

export { expect }
