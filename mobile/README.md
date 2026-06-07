# Wordy — Mobile (Expo / React Native)

The mobile rebuild of Wordy. **Expo + Expo Router + React Native Web**, talking to the
existing `backend/` (reused as-is). See `../docs/react-native-migration-handoff.md` for the
full migration plan and rationale.

## Status

**Steps 1–3 of the migration are done: scaffold + auth/networking foundation + lobby.**

Built so far:

- Expo app (SDK 56, Expo Router, typed routes) under `src/`.
- **Token auth client** `src/api/client.ts` — RN mirror of the web `apiClient.ts`. Access
  token in memory; refresh token in secure storage, sent in the request **body** on
  `/auth/refresh` and `/auth/logout` (no cookies on native).
- **Cross-platform storage** `src/lib/storage.ts` — `expo-secure-store` on native,
  `localStorage` on the web build.
- **Guest storage** `src/lib/guestStorage.ts` — port of the web util (async + `expo-crypto` UUID).
- **Auth context** `src/auth/auth-context.tsx` — bootstrap-on-launch (refresh → registered,
  else guest, else login), plus `login` / `register` / `playAsGuest` / `logout`.
- **Socket factory** `src/net/socket.ts` — `io(baseUrl, { auth })` with the same fresh-token
  callback the web app uses (access token for users, minted guest token for guests).
- **Shared socket** `src/net/socket-context.tsx` — a `SocketProvider` owning one app socket
  (created on auth, torn down on logout) plus the online-users list, so the lobby and later
  game screens share a single connection.
- **Lobby** `src/app/index.tsx` + `src/lobby/use-lobby.ts` — player stats, Find Match flow,
  online-users list with invite / accept / cancel, and a match-found overlay. Invite +
  matchmaking events are ported from `frontend/pages/index.tsx` with the same payload shapes.
- **Screens**: `login` (login / register / play-as-guest) and `index` (the lobby).

Not yet built (next steps, see handoff §7): pre-game lobby, gameplay (grid / adjacency /
word submit / timer / turns / game-end), profile, country/passports, Google sign-in, landing
page. A matched game currently shows a placeholder overlay.

## Run

```bash
# 1. Start the backend (separate terminal) — needs backend/.env with MONGODB_URI etc.
cd ../backend && npm run dev        # http://localhost:4000

# 2. Start the app
cd ../mobile
npm run web        # browser (fastest to iterate)
npm run ios        # iOS simulator
npm run android    # Android emulator
```

Test accounts: `john@test.com` / `jane@test.com` / `test@test.com`, all `password123`.

## Backend base URL

`src/config.ts` resolves it:

- iOS simulator / web → `http://localhost:4000`
- Android emulator → `http://10.0.2.2:4000`
- Override with `EXPO_PUBLIC_API_URL` (see `.env.example`) — **required** for a physical
  device (use the dev machine's LAN IP) and for production.

## Backend CORS

The backend now allows the Expo web origin. Both `backend/src/server.ts` (HTTP) and
`backend/src/WebSocketManager.ts` (Socket.io) use an allowlist of `http://localhost:3000`
(existing app), `http://localhost:8081` (Expo web), and `FRONTEND_URL` when set. Native apps
send no `Origin` and are unaffected. (104 backend tests still pass.)

## Conventions

Repo Prettier style (no semicolons, no trailing commas, 2-space, 120 width) — see `.prettierrc`.
Path alias `@/*` → `src/*`.
