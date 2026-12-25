// One "player session" as the app produces it over HTTP: what a client does
// between opening the lobby and leaving. Used by smoke.js and load.js.

import http from "k6/http"
import { check, group, sleep } from "k6"

import { BASE_URL, NATIVE_HEADERS, authHeaders } from "./config.js"

// A few real words and a few made-up ones: the lookup hits the DB either way.
const WORDS = ["apple", "house", "tiger", "plant", "zzzzq", "river", "stone", "xqxqx"]

export function lobbySession(tokens) {
  let { accessToken, refreshToken } = tokens

  group("lobby", () => {
    const me = http.get(`${BASE_URL}/api/currentUserData`, {
      ...authHeaders(accessToken),
      tags: { name: "GET /api/currentUserData" }
    })
    check(me, { "currentUserData: 200": (r) => r.status === 200 })

    const online = http.get(`${BASE_URL}/api/getOnlineUsers`, {
      ...authHeaders(accessToken),
      tags: { name: "GET /api/getOnlineUsers" }
    })
    check(online, { "getOnlineUsers: 200": (r) => r.status === 200 })

    // No game running for these users, so 404 is the correct answer here.
    const state = http.get(`${BASE_URL}/api/getCurrentGameState`, {
      ...authHeaders(accessToken),
      tags: { name: "GET /api/getCurrentGameState" },
      responseCallback: http.expectedStatuses(404) // don't count the 404 as a failed request
    })
    check(state, { "getCurrentGameState: 404 (no game)": (r) => r.status === 404 })
  })

  // Think time: real users pause between actions. Without it each VU fires
  // requests back to back, which models a bot, not a person.
  sleep(1 + Math.random() * 2)

  group("word lookup", () => {
    const word = WORDS[Math.floor(Math.random() * WORDS.length)]
    const res = http.get(`${BASE_URL}/api/word/${word}`, { tags: { name: "GET /api/word/:word" } })
    check(res, { "word lookup: 200": (r) => r.status === 200 })
  })

  sleep(1 + Math.random() * 2)

  group("token refresh", () => {
    const res = http.post(`${BASE_URL}/auth/refresh`, JSON.stringify({ refreshToken }), {
      headers: NATIVE_HEADERS,
      tags: { name: "POST /auth/refresh" }
    })
    const ok = check(res, { "refresh: 200": (r) => r.status === 200 })
    // Refresh tokens rotate: the old one is dead now, keep the new pair.
    if (ok) {
      accessToken = res.json("accessToken")
      refreshToken = res.json("refreshToken")
    }
  })

  return { accessToken, refreshToken }
}
