import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals"

// The auth client. A bug here logs people out, and e2e only walks the happy
// path. `fetch` and `@/lib/storage` are fakes; the module is loaded fresh for
// every test because the tokens and the in-flight refresh are module state.

const BASE = "http://api.test"
const REFRESH_KEY = "refreshToken"

type Client = typeof import("@/api/client")
type FetchMock = jest.Mock<(url: string, init?: RequestInit) => Promise<Response>>

let client: Client
let store: Map<string, string>
let fetchMock: FetchMock

// A minimal Response: the client only reads ok, status and json().
function response(status: number, body: unknown = {}): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

// A response the test resolves when it chooses, so calls can overlap.
function deferred() {
  let resolve!: (res: Response) => void
  const promise = new Promise<Response>((r) => (resolve = r))
  return { promise, resolve }
}

async function load(os: "web" | "ios", stored: Record<string, string> = {}): Promise<void> {
  jest.resetModules()
  store = new Map(Object.entries(stored))
  jest.doMock("react-native", () => ({ Platform: { OS: os } }))
  jest.doMock("@/config", () => ({ baseUrl: BASE }))
  jest.doMock("@/lib/storage", () => ({
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => void store.set(key, value),
    deleteItem: async (key: string) => void store.delete(key)
  }))
  // require, not import(): it has to run after the mocks above, on a fresh
  // module registry, and jest-expo doesn't run dynamic import() without
  // --experimental-vm-modules.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  client = require("@/api/client")
}

const callsTo = (path: string) => fetchMock.mock.calls.filter(([url]) => url === `${BASE}${path}`)
const bodyOf = (init?: RequestInit) => JSON.parse(String(init?.body))
const headersOf = (init?: RequestInit) => new Headers(init?.headers)

beforeEach(() => {
  fetchMock = jest.fn<(url: string, init?: RequestInit) => Promise<Response>>()
  globalThis.fetch = fetchMock as unknown as typeof fetch
})

afterEach(() => {
  jest.dontMock("react-native")
})

describe("getBaseUrl", () => {
  it("is the configured backend URL (the socket connects there too)", async () => {
    await load("web")
    expect(client.getBaseUrl()).toBe(BASE)
  })
})

describe("single-flight refresh", () => {
  // Refresh tokens rotate and the server treats a replayed one as theft,
  // revoking the session: concurrent callers must share one request.
  it("sends one POST /auth/refresh for several concurrent refresh() calls", async () => {
    await load("ios", { [REFRESH_KEY]: "r1" })
    const pending = deferred()
    fetchMock.mockReturnValueOnce(pending.promise)

    const calls = [client.refresh(), client.refresh(), client.refresh()]
    pending.resolve(response(200, { accessToken: "a2", refreshToken: "r2" }))

    expect(await Promise.all(calls)).toEqual(["a2", "a2", "a2"])
    expect(callsTo("/auth/refresh")).toHaveLength(1)
  })

  it("sends one refresh when several apiFetch() calls get a 401 at once, and retries each with the new token", async () => {
    await load("ios", { [REFRESH_KEY]: "r1" })
    client.setAccessToken("expired")
    const pending = deferred()
    fetchMock.mockImplementation(async (url, init) => {
      if (url === `${BASE}/auth/refresh`) return pending.promise
      return headersOf(init).get("Authorization") === "Bearer a2" ? response(200) : response(401)
    })

    const calls = ["/api/a", "/api/b", "/api/c"].map((path) => client.apiFetch(path))
    // Let all three see their 401 and join the refresh before it answers.
    await new Promise((r) => setTimeout(r, 0))
    pending.resolve(response(200, { accessToken: "a2", refreshToken: "r2" }))

    expect((await Promise.all(calls)).map((res) => res.status)).toEqual([200, 200, 200])
    expect(callsTo("/auth/refresh")).toHaveLength(1)
    expect(store.get(REFRESH_KEY)).toBe("r2")
  })

  it("sends a new request once the previous refresh has settled", async () => {
    await load("ios", { [REFRESH_KEY]: "r1" })
    fetchMock
      .mockResolvedValueOnce(response(200, { accessToken: "a2", refreshToken: "r2" }))
      .mockResolvedValueOnce(response(200, { accessToken: "a3", refreshToken: "r3" }))

    expect(await client.refresh()).toBe("a2")
    expect(await client.refresh()).toBe("a3")
    expect(callsTo("/auth/refresh").map(([, init]) => bodyOf(init).refreshToken)).toEqual(["r1", "r2"])
  })

  it("sends a new request after a refresh that failed", async () => {
    await load("web")
    fetchMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(response(200, { accessToken: "a2" }))

    expect(await client.refresh()).toBeNull()
    expect(await client.refresh()).toBe("a2")
    expect(callsTo("/auth/refresh")).toHaveLength(2)
  })
})

describe("apiFetch", () => {
  it("attaches the access token as a Bearer header, keeping the caller's headers", async () => {
    await load("web")
    client.setAccessToken("a1")
    fetchMock.mockResolvedValue(response(200))

    await client.apiFetch("/api/currentUserData", { headers: { Accept: "application/json" } })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${BASE}/api/currentUserData`)
    expect(headersOf(init).get("Authorization")).toBe("Bearer a1")
    expect(headersOf(init).get("Accept")).toBe("application/json")
  })

  it("sends no Authorization header without a token", async () => {
    await load("web")
    fetchMock.mockResolvedValue(response(200))

    await client.apiFetch("/api/isAuthenticated")

    expect(headersOf(fetchMock.mock.calls[0][1]).has("Authorization")).toBe(false)
  })

  it("on a 401 refreshes once and retries once, never looping", async () => {
    await load("web")
    client.setAccessToken("expired")
    fetchMock.mockImplementation(async (url) =>
      url === `${BASE}/auth/refresh` ? response(200, { accessToken: "a2" }) : response(401)
    )

    const res = await client.apiFetch("/api/getOnlineUsers")

    expect(res.status).toBe(401)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${BASE}/api/getOnlineUsers`,
      `${BASE}/auth/refresh`,
      `${BASE}/api/getOnlineUsers`
    ])
    expect(headersOf(fetchMock.mock.calls[2][1]).get("Authorization")).toBe("Bearer a2")
  })

  it("returns the original 401 without retrying when the refresh fails", async () => {
    await load("web")
    const unauthorized = response(401)
    fetchMock.mockResolvedValueOnce(unauthorized).mockResolvedValueOnce(response(401))

    expect(await client.apiFetch("/api/getCurrentGameState")).toBe(unauthorized)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(client.getAccessToken()).toBeNull()
  })

  it("apiJson returns the parsed body", async () => {
    await load("web")
    fetchMock.mockResolvedValue(response(200, { users: [] }))

    expect(await client.apiJson("/api/getOnlineUsers")).toEqual({ users: [] })
  })
})

describe("refresh on native (secure store)", () => {
  it("gives null without a request when no refresh token is stored", async () => {
    await load("ios")

    expect(await client.refresh()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("sends the stored token, says it's native, and stores the rotated one", async () => {
    await load("ios", { [REFRESH_KEY]: "r1" })
    fetchMock.mockResolvedValue(response(200, { accessToken: "a2", refreshToken: "r2" }))

    expect(await client.refresh()).toBe("a2")

    const [, init] = fetchMock.mock.calls[0]
    expect(bodyOf(init)).toEqual({ refreshToken: "r1" })
    expect(headersOf(init).get("X-Client")).toBe("native")
    expect(store.get(REFRESH_KEY)).toBe("r2")
    expect(client.getAccessToken()).toBe("a2")
  })

  it("clears the stored token when the server refuses it", async () => {
    await load("ios", { [REFRESH_KEY]: "r1" })
    client.setAccessToken("a1")
    fetchMock.mockResolvedValue(response(401))

    expect(await client.refresh()).toBeNull()
    expect(store.has(REFRESH_KEY)).toBe(false)
    expect(client.getAccessToken()).toBeNull()
  })

  // Current behaviour, asserted so a change is deliberate: being offline
  // must not log you out.
  it("keeps the stored token on a network error", async () => {
    await load("ios", { [REFRESH_KEY]: "r1" })
    client.setAccessToken("a1")
    fetchMock.mockRejectedValue(new TypeError("Network request failed"))

    expect(await client.refresh()).toBeNull()
    expect(store.get(REFRESH_KEY)).toBe("r1")
    expect(client.getAccessToken()).toBeNull()
  })

  it("keeps a guest's refresh token in memory only, and refreshes with it", async () => {
    await load("ios", { [REFRESH_KEY]: "old-user-token" })
    fetchMock
      .mockResolvedValueOnce(response(200, { guestId: "guest-1", accessToken: "g1", refreshToken: "gr1" }))
      .mockResolvedValueOnce(response(200, { guestId: "guest-1", accessToken: "g2", refreshToken: "gr2" }))

    expect(await client.startGuest()).toBe("guest-1")
    expect(store.has(REFRESH_KEY)).toBe(false)

    expect(await client.refresh()).toBe("g2")
    expect(bodyOf(callsTo("/auth/refresh")[0][1])).toEqual({ refreshToken: "gr1" })
    expect(store.has(REFRESH_KEY)).toBe(false)
    expect(client.getSessionGuestId()).toBe("guest-1")
  })
})

describe("refresh on web (httpOnly cookie)", () => {
  it("sends an empty body with credentials, so the cookie does the work", async () => {
    await load("web")
    fetchMock.mockResolvedValue(response(200, { accessToken: "a2" }))

    expect(await client.refresh()).toBe("a2")

    const [, init] = fetchMock.mock.calls[0]
    expect(init?.credentials).toBe("include")
    expect(bodyOf(init)).toEqual({})
    expect(headersOf(init).has("X-Client")).toBe(false)
  })

  it("sends a token left in localStorage from before the cookie once, then deletes it", async () => {
    await load("web", { [REFRESH_KEY]: "legacy" })
    fetchMock.mockResolvedValue(response(200, { accessToken: "a2" }))

    await client.refresh()
    await client.refresh()

    expect(callsTo("/auth/refresh").map(([, init]) => bodyOf(init))).toEqual([{ refreshToken: "legacy" }, {}])
    expect(store.has(REFRESH_KEY)).toBe(false)
  })

  it("never stores a refresh token, even if one comes in the body", async () => {
    await load("web")
    fetchMock.mockResolvedValue(response(200, { accessToken: "a2", refreshToken: "r2" }))

    await client.refresh()

    expect(store.has(REFRESH_KEY)).toBe(false)
  })

  it("a guest's refresh gives the guest id back", async () => {
    await load("web")
    fetchMock.mockResolvedValue(response(200, { accessToken: "g2", guestId: "guest-7" }))

    await client.refresh()

    expect(client.getSessionGuestId()).toBe("guest-7")
  })
})

describe.each([
  ["login", "/login", (c: Client) => c.login("a@b.c", "pw"), { email: "a@b.c", password: "pw" }],
  [
    "register",
    "/register",
    (c: Client) => c.register("a@b.c", "pw", "Ann"),
    { email: "a@b.c", password: "pw", userName: "Ann" }
  ]
])("%s", (_name, path, call, body) => {
  it("adopts the tokens on success", async () => {
    await load("ios")
    fetchMock.mockResolvedValue(response(200, { user: {}, accessToken: "a1", refreshToken: "r1" }))

    expect((await call(client)).ok).toBe(true)
    expect(callsTo(path)).toHaveLength(1)
    expect(bodyOf(callsTo(path)[0][1])).toEqual(body)
    expect(client.getAccessToken()).toBe("a1")
    expect(store.get(REFRESH_KEY)).toBe("r1")
  })

  it("adopts nothing on an error response", async () => {
    await load("ios")
    fetchMock.mockResolvedValue(response(400, { error: "nope" }))

    expect(await call(client)).toEqual({ ok: false, data: { error: "nope" } })
    expect(client.getAccessToken()).toBeNull()
  })

  it("adopts nothing from an OK response without an access token", async () => {
    await load("ios")
    fetchMock.mockResolvedValue(response(200, { refreshToken: "r1" }))

    expect((await call(client)).ok).toBe(false)
    expect(store.has(REFRESH_KEY)).toBe(false)
  })

  it("survives a body that isn't JSON", async () => {
    await load("web")
    fetchMock.mockResolvedValue({ ok: false, status: 502, json: () => Promise.reject(new Error("html")) } as Response)

    expect(await call(client)).toEqual({ ok: false, data: {} })
  })
})

describe("registerGuest", () => {
  it("proves the guest with their access token and adopts the new account's tokens", async () => {
    await load("web")
    client.setAccessToken("guest-token")
    fetchMock.mockResolvedValue(response(201, { user: {}, accessToken: "a1" }))

    expect((await client.registerGuest("a@b.c", "pw", "Ann", true)).ok).toBe(true)

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${BASE}/register-guest`)
    expect(headersOf(init).get("Authorization")).toBe("Bearer guest-token")
    expect(bodyOf(init)).toEqual({ email: "a@b.c", password: "pw", userName: "Ann", keepStats: true })
    expect(client.getAccessToken()).toBe("a1")
  })

  it("sends no Authorization header without a token", async () => {
    await load("web")
    fetchMock.mockResolvedValue(response(401, { error: "not a guest" }))

    expect((await client.registerGuest("a@b.c", "pw", "Ann", false)).ok).toBe(false)
    expect(headersOf(fetchMock.mock.calls[0][1]).has("Authorization")).toBe(false)
  })
})

describe("startGuest", () => {
  it("gives null when the server refuses or can't be reached", async () => {
    await load("web")
    fetchMock.mockResolvedValueOnce(response(429)).mockRejectedValueOnce(new Error("offline"))

    expect(await client.startGuest()).toBeNull()
    expect(await client.startGuest()).toBeNull()
  })
})

describe("logout", () => {
  it("native: sends the stored token, then forgets everything", async () => {
    await load("ios", { [REFRESH_KEY]: "r1" })
    client.setAccessToken("a1")
    fetchMock.mockResolvedValue(response(200))

    await client.logout()

    expect(bodyOf(callsTo("/auth/logout")[0][1])).toEqual({ refreshToken: "r1" })
    expect(client.getAccessToken()).toBeNull()
    expect(store.has(REFRESH_KEY)).toBe(false)
  })

  it("web: sends no token (the cookie names the session)", async () => {
    await load("web")
    fetchMock.mockResolvedValue(response(200))

    await client.logout()

    expect(bodyOf(callsTo("/auth/logout")[0][1])).toEqual({})
  })

  it("forgets the session even when the request throws", async () => {
    await load("ios")
    fetchMock.mockResolvedValueOnce(response(200, { guestId: "guest-1", accessToken: "g1", refreshToken: "gr1" }))
    await client.startGuest()
    store.set(REFRESH_KEY, "stale")
    fetchMock.mockRejectedValueOnce(new Error("offline"))

    await client.logout()

    expect(client.getAccessToken()).toBeNull()
    expect(client.getSessionGuestId()).toBeNull()
    expect(store.has(REFRESH_KEY)).toBe(false)
    // The guest's in-memory token is gone too: nothing to refresh with.
    expect(await client.refresh()).toBeNull()
    expect(callsTo("/auth/refresh")).toHaveLength(0)
  })
})
