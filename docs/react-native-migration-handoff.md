# React Native Migration — Handoff

> **Audience:** the next person/agent picking up the mobile rebuild of Wordy.
> **Status at handoff:** token-auth migration is **done and verified** (see "What's already done"). The RN migration itself has **not been started** — this doc is everything decided + everything you'll need to start it.

---

## 1. The decision (and why)

The goal is to ship Wordy to the app stores with **mobile as the priority**, while keeping a web presence. After evaluating options, the chosen direction is:

**React Native + Expo**, plus a **separate static landing page** for SEO/discovery.

Reasoning (don't relitigate unless requirements changed):

- **Why not Capacitor?** Capacitor reuses the current Next.js web app in a WebView (zero rewrite, best web), but mobile is "web in a shell" — and mobile feel is the priority for a casual game. The frontend is small, so the rewrite cost that normally favors Capacitor is low here.
- **Why not Flutter / Compose Multiplatform?** They render the web build to a `<canvas>` (CanvasKit), so **Playwright/Testing-Library can't see any DOM** — web testing is structurally painful. The user confirmed this from experience. (React Native Web renders **real DOM**, so it does NOT have this problem — our Playwright e2e approach carries over.)
- **Why RN + Expo?** Best native mobile feel (the priority); tiny frontend = low rewrite cost; **React Native Web** gives a web build from the same codebase that stays DOM-testable; reuses the team's React knowledge.
- **Does web suffer?** The *app* is behind login (no SEO value there). Discovery/SEO is handled by a **separate static landing page** ("Play in browser" + store badges) — the standard marketing-site-vs-app split. So web doesn't meaningfully suffer.

**"Same code on all platforms" — precise meaning:** RN is a **rewrite** of the current Next.js UI into RN primitives (`View`/`Text`/`Pressable`, not `div`/`p`/CSS). *After* that rewrite, **Expo + React Native Web** produces web + iOS + Android from one codebase.

**What Expo is:** a batteries-included platform on top of React Native — one command runs web/iOS/Android, prebuilt native modules (secure storage, Google sign-in, notifications), cloud builds (EAS, no Mac needed for iOS), file-based routing (Expo Router, like Next.js pages), and OTA updates. It's the recommended default way to start RN. React Native Web ships integrated.

---

## 2. What's already done (the foundation you build on)

The auth system was migrated from cookie sessions to **JWT tokens** specifically so it works uniformly across web + native + sockets. **The entire backend is reused as-is by the RN app** — only the frontend rendering layer is rewritten.

Token model:
- **Access token**: short JWT (15m), sent as `Authorization: Bearer <token>`, held in memory.
- **Refresh token**: 30d, opaque, stored **hashed** in `RefreshToken` collection (revocable, rotated on each use, with reuse-detection that burns the token family on replay).
- **Dual transport** — this is the key part for you: refresh token is delivered **both** as an httpOnly cookie (web) **and** in the JSON response body (native). **Native clients use the body** and store it in secure storage; they ignore cookies.
- **Guests** get a signed guest token via `POST /auth/guest-token` so sockets can verify them.
- **Sockets** authenticate via the Socket.io handshake: `io(url, { auth: { token } })`; a handshake middleware verifies it and the verified id is authoritative.

Verified working: backend 104 Jest tests, live curl flow (register/login/refresh/rotation/reuse-detection/logout/guest), and 24 Playwright e2e across Chromium/Firefox/WebKit.

See also: `CLAUDE.md` → "Authentication (token-based)" and memory notes `token-auth-migration`, `ts-node-global-augmentation-ignored`.

---

## 3. Backend reference (what the RN app talks to)

- **Stack:** Express + TypeScript, Socket.io, MongoDB/Mongoose. Dev port **4000** (`cd backend && npm run dev`). Prod on Render behind Cloudflare.
- **Base URL pattern** (current web): `"" ` in prod, `http://localhost:4000` in dev. For RN dev on a physical device you'll need the host machine's LAN IP, not `localhost` (Android emulator uses `10.0.2.2`).

### Auth endpoints (all reused by RN)
| Method | Path | Notes |
|---|---|---|
| POST | `/register` | `{email,password,userName}` → `{user, accessToken, refreshToken}` |
| POST | `/register-guest` | guest→user conversion; returns tokens |
| POST | `/login` | `{email,password}` → `{user, accessToken, refreshToken}` |
| POST | `/auth/refresh` | refresh via **cookie OR `{refreshToken}` body** → new access (+rotated refresh). **RN uses the body.** |
| POST | `/auth/logout` | revoke; RN sends `{refreshToken}` in body |
| POST | `/auth/guest-token` | `{guestId}` (must start with `guest-`) → `{token}` for socket auth |
| GET | `/api/currentUserData` | requires `Authorization: Bearer` |
| GET | `/api/isAuthenticated` | validates the Bearer token |

### Other authed endpoints
`/api/getOnlineUsers`, `/api/getCurrentGameState`, `/api/settings/country` (PUT), `/api/passports`, `/api/word/:word`, admin under `/api/admin/*`. All require `Authorization: Bearer`.

### Socket.io events (reused verbatim — see `CLAUDE.md` for the full list)
Connect with `io(baseUrl, { auth: { token } })`. Registered users send their access token; guests send a guest token from `/auth/guest-token`. Then emit `user-connected` (the server now uses the **verified** id, so the userId payload is no longer trusted). Gameplay events: `submit-word`, `send-invite`/`accept-invite`, `find-match`, `player-ready`, `quit-game`, etc. Server emits `game-start`, `game-state-update`, `timer-start`, `turn-expired`, `game-ended`, `online-users-update`, …

### Backend changes you'll likely need to make
1. **Socket.io CORS origin is hardcoded** to `http://localhost:3000` in `backend/src/WebSocketManager.ts` (constructor). Native apps don't send a browser Origin so they connect fine, but the **RN web build** and any new dev origins need to be added/loosened.
2. **HTTP CORS** (`server.ts`) is `FRONTEND_URL || http://localhost:3000` with `credentials:true`. Fine for native; update for the RN web origin + landing page domain.
3. **Google sign-in endpoint does not exist yet** — see §6.

---

## 4. Current frontend (what you're rewriting)

Next.js 13 (pages router) + React 18 + Tailwind + socket.io-client. This is the **reference behavior** to reproduce in RN, not code to port line-by-line.

Key files:
- `frontend/pages/index.tsx` — **~1200 lines, the whole game** (lobby, pre-game, grid, turns, timer, sockets, chat, game-end). This is the bulk of the rewrite. Read it as the spec.
- `frontend/pages/login.tsx`, `register.tsx`, `admin/*`.
- `frontend/components/` — `Lobby`, `PreGame`, `GameGrid`, `ButtonContainer`, `SubmittedWords`, `GameEndModal`, `PassportsModal`, `CountrySelect`, `AddWordModal`, `AdminUserCard`.
- `frontend/utils/apiClient.ts` — **the token client; your RN version mirrors this** (see §5).
- `frontend/utils/guestStorage.ts` — guest data in **`localStorage`**; RN must swap to `expo-secure-store`/AsyncStorage.
- `frontend/utils/countryUtils.ts` — country code → flag helper.

### Gameplay rules (to reproduce)
5×5 grid, starts with a random 5-letter word in the middle row. Players select **adjacent** cells to form words (min 2 letters), must be in the dictionary and not previously used, score = word length. 90-second turn timer; **2 missed turns forfeits**. Game ends when the grid is full. Guests play via localStorage stats; Elo ratings for all player types.

### ⚠️ Timer is a Web Worker
The turn timer runs in a **Web Worker**: `frontend/public/timerWorker.worker.js`, loaded via `new Worker("/timerWorker.worker.js")` in `index.tsx`. **React Native has no Web Workers.** Replace with a plain `setInterval`/`setTimeout` timer (or rely on server `timer-start`/`turn-expired` events, which already exist). On the RN **web** build a worker would still work, but use one cross-platform approach.

---

## 5. RN auth client (mirror of `apiClient.ts`)

The web `apiClient.ts` keeps the access token in memory and the refresh token in an httpOnly cookie. **RN has no cookies**, so:

- **Access token**: in memory (module variable / context), same as web.
- **Refresh token**: store in **`expo-secure-store`** (Keychain/Keystore). On `/auth/refresh` and `/auth/logout`, send it in the **request body** (`{refreshToken}`) — the backend already supports this.
- **Bootstrap on launch**: read refresh token from secure store → `POST /auth/refresh` with it → get access token. (Web does this via the cookie; you do it via secure store.)
- **401 retry**: same pattern — on 401, refresh once, retry.
- **Socket**: `io(baseUrl, { auth: { token } })`; for guests call `/auth/guest-token` first. Use the function-form `auth` callback so the token is fresh on every reconnect (the web build already does this).

This is a small, well-scoped module — copy the web one's structure and swap cookie→secure-store + body transport.

---

## 6. Google sign-in (planned, not built)

Same backend endpoint serves web and native; only the client differs.

1. **Backend (new):** `POST /auth/google` — accept a Google `idToken`, verify it with `google-auth-library`, find-or-create the user, then issue your access+refresh tokens (reuse `issueTokenPair`/the token services already in `backend/src/auth/`). 
2. **Google Cloud Console:** create OAuth client IDs — **Web** (for RNW + landing), **Android** (needs the app's SHA-1 fingerprint), **iOS**. 
3. **RN client:** use `@react-native-google-signin/google-signin` or `expo-auth-session` Google provider → get `idToken` → POST to `/auth/google`.
4. **Web client (RNW/landing):** Google Identity Services → `idToken` → same endpoint.

Do the backend endpoint + web flow first (easy to debug), then wire the native plugin.

---

## 7. Suggested migration order

1. **Scaffold** an Expo app (Expo Router for file-based routing; consider **NativeWind** to reuse Tailwind-style classes). Decide: new `mobile/` package in this repo, or a fresh repo sharing the backend.
2. **Auth + networking first**: build the RN `apiClient` (§5), wire login/register/guest, bootstrap-on-launch, and socket connection. Prove you can authenticate and open an authed socket before touching gameplay.
3. **Lobby + online users** (simpler than gameplay; exercises sockets).
4. **Gameplay**: grid, cell adjacency/selection, word submit, timer (non-Worker), turn handling, game-end. Port the *behavior* from `index.tsx`.
5. **Profile/stats, country, passports** (smaller screens).
6. **Google sign-in** (§6).
7. **Landing page** (separate static/Next.js site: description, screenshots, OG tags, "Play in browser" + store badges).
8. **Admin** — likely keep web-only (don't rebuild in RN unless needed).

---

## 8. Testing

- **Backend:** `cd backend && npm test` — 104 Jest tests, fully mocked, no DB. Keep these green; they cover the token logic and socket auth.
- **RN unit/components:** React Native Testing Library (Jest — same mental model as the existing backend tests).
- **RN native e2e:** **Maestro** (easy) or Detox.
- **RN web e2e:** the existing **Playwright** suite (`npm run test:e2e`) still works against the RNW web build because RN Web renders real DOM. Update selectors/page objects in `e2e/` as the UI changes (repo convention: keep e2e in sync with UI).
- Test accounts: `john@test.com`, `jane@test.com`, `test@test.com` — all `password123`.

---

## 9. Gotchas / landmines

- **No Web Workers in RN** — the turn timer must be reworked (§4).
- **No cookies in RN** — refresh token goes to secure store + request body (§5). The backend already supports body transport; don't try to make native rely on the cookie.
- **`localhost` won't work on devices** — use LAN IP (real device) or `10.0.2.2` (Android emulator) for the backend base URL.
- **Socket.io CORS origin hardcoded** to `localhost:3000` in `WebSocketManager.ts` (§3.4).
- **Backend ts-node quirk** (only relevant if you touch the backend): ts-node ignores `declare global` augmentation of `Express.User`; `req.user` is cast `(req.user as any)._id`. Don't reintroduce the global augmentation. (Memory: `ts-node-global-augmentation-ignored`.)
- **Project conventions** (memory + `.serena/memories/code_style_and_conventions`): no semicolons, no trailing commas, 2-space indent, 120 width; migration scripts go in `backend/migrations/`.

---

## 10. Quick start to get the current app running (to study behavior)

```bash
# backend (port 4000) — needs backend/.env with MONGODB_URI etc.
cd backend && npm run dev
# frontend (port 3000)
cd frontend && npm run dev
# backend tests
cd backend && npm test
# e2e (start backend + frontend first)
npm run test:e2e
```

Then log in as `john@test.com` / `password123` and play through a game to see the target behavior.
