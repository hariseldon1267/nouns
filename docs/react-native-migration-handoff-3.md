# React Native Migration — Handoff #3 (continuation)

> **Read [`react-native-migration-handoff.md`](./react-native-migration-handoff.md) (the decision +
> overall plan) and [`react-native-migration-handoff-2.md`](./react-native-migration-handoff-2.md)
> (gameplay) first.** This doc covers what shipped after gameplay and the detailed plan for the next
> step (**Step 5: profile / stats / country / passports**).

---

## 1. Status

Handoff #2 covered Step 4 (gameplay). Since then:

- ✅ **Step 4 follow-ups done:**
  - **In-game chat** — `send-chat-message` / `receive-chat-message`, unread badge, restore on
    reconnect. Lives in `game-context.tsx` (state + listener + `sendChat`/`openChat`/`closeChat`) and
    the chat modal in `app/game.tsx`.
  - **Reconnect-to-active-game** — on socket connect, registered users fetch
    `/api/getCurrentGameState`; if mid-game, the app drops straight into it (`game-context.tsx`,
    "Reconnect to an in-progress game" effect). Timer resumes via the `timer-start` the server
    re-emits on `user-connected`. Guests are excluded (no Bearer token — matches web).
- ⏭️ **Next — Step 5: profile / stats / country / passports.** **Not started.**

Verified green: `mobile` `tsc` passes, web bundle exports, Prettier clean on touched files; backend
`tsc` clean and **104 Jest tests pass**.

### Migration progress against handoff #1 §7

| # | Step | Status |
|---|------|--------|
| 1 | Scaffold (Expo) | ✅ |
| 2 | Auth + networking | ✅ |
| 3 | Lobby + online users | ✅ |
| 4 | Gameplay (+ chat, + reconnect) | ✅ |
| 5 | **Profile / stats / country / passports** | ⏭️ next |
| 6 | Google sign-in (handoff #1 §6) | ⬜ |
| 7 | Landing page (separate static site) | ⬜ |
| 8 | Admin | ⏭️ keep web-only |

Also outstanding (not numbered steps, but needed before release): real-device testing on iOS/Android
(so far verified via web bundle + `tsc` only), app icon/splash, and EAS build + store submission.

---

## 2. NEXT STEP — Step 5: profile / stats / country / passports

These are the small screens that round out the registered-user experience. **Registered-user only**
— all three endpoints below key off the authenticated user id; guests have no Bearer token.

### Backend contract (all reused, no changes needed)
| Method | Endpoint | Returns / Body | Notes |
|---|---|---|---|
| GET | `/api/currentUserData` | `{ userId, email, userName, rating, wins, losses, draws, country }` | already used by `auth-context.tsx` |
| PUT | `/api/settings/country` | body `{ country }` → `{ country }` | 400 if code not in `ISO_COUNTRY_CODES` |
| GET | `/api/passports` | `{ passports: string[] }` | ISO codes of countries whose players you've beaten |

The web spec is `frontend/components/CountrySelect.tsx` + `PassportsModal.tsx` (+ the stats card
already ported into the mobile lobby `app/index.tsx`).

### Suggested build order
1. **Profile screen** (`app/profile.tsx`, push from a button on the lobby). Show
   name/flag/rating/W-L-D (reuse the `Stat` pattern already in `app/index.tsx`), plus buttons:
   "Change country" and "Passports". For guests, hide country/passports (or show "sign up to unlock").
2. **Country picker** (`game/`-style component or a route): searchable `COUNTRIES` list, tap to
   `PUT /api/settings/country`, then call `auth.refreshUserData()` to refresh the flag everywhere
   (the web does a full `window.location.reload()` — on RN just re-pull user data; don't reload).
3. **Passports modal/screen**: `GET /api/passports`, render the `COUNTRIES` list with collected ones
   first (flag + name), greying out un-collected. Port the sort from `PassportsModal.tsx`.

### ⚠️ You need a `COUNTRIES` list in mobile
`mobile/src/lib/country.ts` currently only has `countryCodeToFlag`. The web's full
`{ code, name }[]` list lives in `frontend/utils/countryUtils.ts` (`COUNTRIES`). Port it into
`mobile/src/lib/country.ts` (or a sibling) — it's a plain data array, copy it over.

### Navigation
Add `app/profile.tsx` (and a country/passports route or in-screen modals) + a `<Stack.Screen>` in
`_layout.tsx`. **Typed-routes gotcha (bit us twice now):** adding a route file does **not** update
`.expo/types/router.d.ts`, and `expo export` does **not** regenerate it — only the dev server does.
Run `npx expo start --web` once (it writes the new route within ~1s; needs a TTY — if your shell
can't give it one, run it as a backgrounded task), **then** `tsc`.

---

## 3. Architecture recap (where gameplay state lives — you'll reuse the patterns)

- **`src/game/game-context.tsx`** — `GameProvider`/`useGame()`, mounted in `_layout.tsx` under
  `SocketProvider`. Owns all gameplay + chat state, every game socket listener, the `setInterval`
  timer, selection/validation, reconnect, and emitters. This is the model for any future
  always-on-during-session shared state.
- **`src/net/socket-context.tsx`** — the one shared socket (`useSocket()`); never open a second one.
- **`src/auth/auth-context.tsx`** — `useAuth()`; `refreshUserData()` re-pulls registered-user data
  (use this after a country change) or re-reads the guest blob.
- **`src/api/client.ts`** — `apiFetch` attaches the Bearer token and refreshes on 401.
- **Repo Prettier style:** no semicolons, no trailing commas, 2-space, 120 width, double quotes.
  Path alias `@/* → src/*`.

### Known limitations carried forward (candidates for polish)
- **Cell selection is tap-only** (no drag). `react-native-gesture-handler` is installed if a
  drag-select gesture is wanted later — adjacency is **orthogonal** (see `game-context.tsx`
  `canSelectCell`).
- **Reconnect & all of Step 5 are registered-user only** (guests have no Bearer token).
- The web "word definition lookup for the *current* word" (`ButtonContainer` → `/api/word/:word`)
  was **not** ported; only *submitted* words are tappable for definitions (data already in
  `game-state-update`). Add it if desired via `apiFetch("/api/word/<w>")`.

---

## 4. Verify before you commit
```bash
cd mobile && npx expo start --web    # once, to regenerate .expo/types if you added a route
cd mobile && npx tsc --noEmit        # types
cd mobile && npx expo export -p web  # bundles (clean up: rm -rf dist)
cd .. && npx prettier --check "mobile/src/**/*.{ts,tsx}"   # see note below
cd backend && npm test               # keep 104 green
```

> **Prettier note:** several **untouched** Expo-template scaffold files under `mobile/src/components`
> and `mobile/src/hooks` (e.g. `animated-icon`, `themed-text`, `use-color-scheme`) fail the repo
> Prettier style and predate this work. The full-glob `--check` will flag them. Either ignore those
> known files, run `prettier --write` on them as a separate cleanup commit, or check only the files
> you touched. All migration code (auth/lobby/game/profile) is clean.

Pointers: handoff #1 for rationale/backend, handoff #2 for gameplay internals, `CLAUDE.md` →
"Authentication (token-based)" + "Socket Events".
