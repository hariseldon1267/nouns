# React Native Migration — Handoff #2 (continuation)

> **Read [`react-native-migration-handoff.md`](./react-native-migration-handoff.md) first** — it has the
> decision, rationale, backend reference, and the overall plan. This doc is the *progress update*:
> what's been built since, the current running state, one known behavior to understand, and the
> detailed plan for the **next step (gameplay)**.

---

## 1. Status

Handoff #1 covered steps 1–2. Since then:

- ✅ **Step 1 — Scaffold**: Expo app in **`mobile/`** (SDK 56, Expo Router, typed routes, `src/` layout).
- ✅ **Step 2 — Auth + networking foundation**: token client, secure storage, guest storage, auth
  context (bootstrap-on-launch), socket factory, login/register/guest screens.
- ✅ **Step 3 — Lobby**: shared socket provider, online-users list, invite/accept/cancel, find-match,
  match-found placeholder.
- ✅ **Backend CORS** updated to allow the Expo web origin (`:8081`) alongside `:3000` + `FRONTEND_URL`.
- ✅ **Step 4 — Gameplay**: pre-game ready screen + the full game (5×5 board, tap-to-select word
  building, place-one-new-letter, server-driven `setInterval` timer, submitted-words panels with
  definitions, game-end banner with rating change, quit flow). See §8 for what/where.
- ⏭️ **Next — Step 4e (optional): in-game chat**, then reconnect-to-active-game on launch, then a
  drag-select gesture if tap-to-select isn't enough. **Not started.**

Everything is verified green: `mobile` `tsc` passes, web bundle exports (`/game` route included),
Prettier clean on the new files; backend `tsc` clean and **104 Jest tests pass**.

---

## 2. What's built in `mobile/` (file map)

```
src/
├── config.ts                 # backend base URL (per-platform dev defaults + EXPO_PUBLIC_API_URL)
├── types.ts                  # OnlineUser (mirrors frontend/types/user.ts)
├── lib/
│   ├── storage.ts            # cross-platform: expo-secure-store (native) / localStorage (web)
│   ├── guestStorage.ts       # guest blob, async, expo-crypto UUID (port of web util)
│   └── country.ts            # countryCodeToFlag
├── api/
│   └── client.ts             # token client: access in memory, refresh in secure store, BODY transport
├── auth/
│   └── auth-context.tsx      # AuthProvider: bootstrap, login/register/playAsGuest/logout
├── net/
│   ├── socket.ts             # createSocket(isGuest): io(url,{auth}) fresh-token callback
│   └── socket-context.tsx    # SocketProvider: one shared socket + online-users; useSocket()
├── lobby/
│   └── use-lobby.ts          # invite + matchmaking state/handlers (the lobby's socket logic)
└── app/                      # Expo Router routes
    ├── _layout.tsx           # providers (GestureHandler/SafeArea/Auth/Socket/Theme) + auth gate
    ├── login.tsx             # login / register / play-as-guest
    └── index.tsx             # the lobby screen
```

**Architecture notes for the next person:**
- The **socket is shared** via `SocketProvider` (created on auth, town down on logout). The game
  screens should consume `useSocket()` — do **not** open a second socket.
- `useLobby(socket, currentUserId)` is the model for how to structure game socket logic: a hook that
  registers listeners in a `useEffect` (with matching `off()` cleanup) and returns state + emitters.
- Repo Prettier style: **no semicolons, no trailing commas, 2-space, 120 width**. Path alias `@/* → src/*`.

---

## 3. Running the stack (current dev setup)

| Service | Command | URL |
|---|---|---|
| Backend | `cd backend && npm run dev` | http://localhost:4000 |
| **New RN app (web)** | `cd mobile && npm run web` | **http://localhost:8081** |
| Old Next.js app (reference) | `cd frontend && npm run dev` | http://localhost:3000 |
| RN native | `cd mobile && npm run ios` / `npm run android` | simulator/emulator |

Test accounts: `john@test.com` / `jane@test.com` / `test@test.com`, all `password123`.

**Two gotchas that already bit us:**
1. **Backend dev is plain `ts-node` — no hot reload.** After *any* backend change you must restart it
   (`pkill -f "ts-node src/server.ts"` then `npm run dev`) or the change isn't live. (This caused a
   confusing "Network error" on login: the running backend still had the old `:3000`-only CORS.)
2. **`games` is in-memory** (`backend/src/state.ts`: `export const games = {}`). A backend restart
   clears all live games — see §4.

---

## 4. Known behavior: "accept invite → players disappear, no game" (NOT a bug)

This is the symptom that looks broken but is just the missing game screen:

1. Accepting an invite (or a found match) makes the backend create a real game
   (`status: "inProgress"`) and put both players in it.
2. `broadcastOnlineUsers` (in `WebSocketManager.ts`) **filters out anyone currently in a game**, so
   both players correctly drop off each other's online list.
3. The mobile app has **no game screen yet** — `useLobby` catches `pre-game` and shows a placeholder
   overlay. So from the user's side: "they vanished and nothing started."

**Consequence to be aware of while testing:** because there's no gameplay/quit/end yet, every accepted
match leaves a **phantom in-progress game in memory forever**, and those players stay filtered out of
the lobby. Interim workaround: **restart the backend** to clear in-memory games. The real fix is Step 4
(build gameplay, including quit/end that cleans the game up).

---

## 5. NEXT STEP — Step 4: Gameplay

The spec is `frontend/pages/index.tsx` (the ~1200-line web component) + `frontend/components/`
(`PreGame`, `GameGrid`, `SubmittedWords`, `GameEndModal`, `ButtonContainer`). Reproduce the
*behavior* in RN primitives; don't port line-by-line. Suggested build order:

### 5a. Pre-game "ready" screen
- New route `app/game.tsx` (or `app/pre-game.tsx` + `app/game.tsx`). On `pre-game`, navigate there.
- Show both players (name/flag/rating) and a **Ready** button → emit `player-ready {gameId, playerId}`.
- Listen `opponent-ready`; when both ready the server emits `game-start`.
- **Back** button → emit `cancel-pre-game {gameId}`; listen `pre-game-cancelled` → return to lobby.
- Move the `pre-game` handling out of `use-lobby.ts` (currently a placeholder) into the game flow.

### 5b. The game screen
- On `game-start`, render the 5×5 grid from `gameData.gameGrid`, set whose turn it is
  (`gameData.turn === currentUserId`).
- **Cell selection / adjacency** is the main new UI work. Rules (handoff #1 §4): select **adjacent**
  cells (incl. diagonals — confirm against `GameGrid.tsx`), min 2 letters, build a word; one new
  letter is placed per move (`newLetterCell`). On native, a drag-select gesture (use
  `react-native-gesture-handler`, already installed) or tap-to-select.
- **Submit** → emit `submit-word { gameId, selectedCells:[{row,column}], word, gameGrid, newLetterCell }`.
- Listen `game-state-update` (full game object: `gameGrid`, `turn`, `player1{id,score,words,country}`,
  `player2{...}`, `lastSubmittedWord`, `lastSubmittedCells`, `lastNewLetterCell`, `wordDefinitions`,
  `messages`) → re-render grid, scores, submitted-words list, highlight the last word briefly.
- Listen `submit-word-failure` (string) → show transient error.
- **Quit** → emit `quit-game { gameId, playerId }`; listen `game-quit` (opponent quit).

### 5c. Timer (⚠️ the landmine from handoff #1 §4)
The web app runs the turn timer in a **Web Worker** (`frontend/public/timerWorker.worker.js`).
**RN has no Web Workers.** Replace it:
- Server already drives turns: listen `timer-start { duration }` (ms) and `turn-expired { turn }`.
- Use a plain `setInterval`/`setTimeout` for the visible countdown, reset on each `timer-start`.
- Rules: 90s/turn; **2 missed turns forfeits** (server enforces — see `game-ended` reason).

### 5d. Game end
- Listen `game-ended { result: 'win'|'lose'|'draw', reason, ratingChange }`.
- Show a result modal; **for guests**, update local stats via `guestStorage.updateGuestStats`
  (rating += ratingChange, increment wins/losses/draws) — see web handler at `index.tsx:227`.
- Return to lobby; the backend removes the finished game so both players reappear online.

### 5e. (Optional, later) in-game chat
`send-chat-message` / `receive-chat-message { senderId, senderEmail, message, timestamp }`.

---

## 6. Event contract (quick reference)

**Lobby — DONE (`src/lobby/use-lobby.ts`)**
| Dir | Event | Payload |
|---|---|---|
| → | `send-invite` | `{ toUserId, fromUserId }` |
| → | `accept-invite` | `{ fromUserId, toUserId }` |
| → | `cancel-invite` | `{ fromUserId, toUserId }` |
| → | `find-match` / `cancel-find-match` | `{ userId }` |
| ← | `online-users-update` | `{ onlineUsers: [{_id,email,userName,rating,country}] }` |
| ← | `receive-invite` | `{ fromUserId, fromUserName }` |
| ← | `invite-cancelled` | `{ fromUserId }` |
| ← | `accept-invite-failure` | `{ message }` |
| ← | `sent-invites` | `{ sentInviteUserIds: string[] }` |
| ← | `player-entered-game` | `{ playerId }` |
| ← | `searching-for-match` / `find-match-cancelled` | — |

**Gameplay — TODO**
| Dir | Event | Payload |
|---|---|---|
| ← | `pre-game` | `{ gameId, player1{id,email,userName,rating,country}, player2{…}, ratingChanges }` |
| → | `player-ready` | `{ gameId, playerId }` |
| ← | `opponent-ready` / `pre-game-cancelled` | — |
| → | `cancel-pre-game` | `{ gameId }` |
| ← | `game-start` | `{ gameId, gameData:{ gameGrid, turn, player1{id,…}, player2{…} } }` |
| → | `submit-word` | `{ gameId, selectedCells:[{row,column}], word, gameGrid, newLetterCell }` |
| ← | `game-state-update` | full game object (see §5b) |
| ← | `submit-word-failure` | `string` |
| ← | `timer-start` | `{ duration }` (ms) |
| ← | `turn-expired` | `{ turn }` |
| → | `quit-game` | `{ gameId, playerId }` |
| ← | `game-ended` | `{ result, reason, ratingChange }` |

---

## 7. Verify before you commit
```bash
cd mobile && npx tsc --noEmit          # types
cd mobile && npx expo export -p web    # bundles (clean up: rm -rf dist)
cd .. && npx prettier --check "mobile/src/**/*.{ts,tsx}"
cd backend && npm test                 # keep 104 green
```

Pointers: handoff #1 for rationale/backend, `CLAUDE.md` → "Authentication (token-based)" + "Socket
Events", `mobile/README.md` for the short version.

> ⚠️ Typed-routes gotcha (bit us in Step 4): adding `app/game.tsx` doesn't update
> `.expo/types/router.d.ts`, so `router.push("/game")` fails `tsc` until the types regenerate.
> `expo export` does **not** regenerate them — only the dev server does. Run `expo start` once (it
> writes the new route within a second), then `tsc`.

---

## 8. Step 4 — what was built (file map)

```
src/
├── game/
│   ├── game-context.tsx   # GameProvider + useGame(): ALL gameplay state, socket
│   │                       #   listeners, the setInterval timer, selection/letter
│   │                       #   logic, client-side word validation, emitters.
│   ├── PreGameView.tsx    # ready screen (port of components/PreGame.tsx)
│   ├── GameBoard.tsx      # 5×5 grid; TextInput empty cells, tap-to-select filled
│   └── SubmittedWords.tsx # two score panels + word-definition modal
└── app/
    └── game.tsx           # the route: pre-game | in-game | end-banner by phase
```

**Why a provider, not a `use-game` hook in the screen:** the `pre-game` event arrives while the user
is still on the lobby (the game screen isn't mounted yet). `GameProvider` is mounted in `_layout.tsx`
under `SocketProvider`, so it never misses it. The lobby watches `phase` and `router.push("/game")`s
on `preGame`; the game screen `router.replace("/")`s when `phase` returns to `idle`.

**Key behavior decisions (all match the web app):**
- **Tap-to-select**, not drag. Adjacency for building the path is **orthogonal only** (matches
  `canSelectCell` in `index.tsx`; the looser diagonal check in web's `validateWord` is a superset that
  never rejects an orthogonal path). Tapping the last-selected cell pops it.
- **One new letter / turn**: empty cells render as `TextInput` only while it's your turn and no letter
  is placed yet; placing one freezes the rest. `validateWord` (ported verbatim) gates submit before
  emitting — the backend trusts the submitted `selectedCells`/`gameGrid`, so this matters.
- **Timer**: server-driven. Reset on every `timer-start { duration }` (ms), stopped on `turn-expired`
  / `game-ended`. (Web Worker → plain `setInterval`.)
- **Quit** emits `quit-game`; the backend ends the game via `game-ended` (reason "Opponent quit…") —
  there is **no** `game-quit` event despite §5b/§6 mentioning one. We only handle `game-ended`.
- **Guests**: on `game-ended`, `applyGuestDelta` read-modify-writes the stored guest blob
  (rating += change, increment W/L/D), then the lobby refreshes from it.

**Not included in the first gameplay pass:** in-game chat (§5e), reconnect-to-active-game on launch
(`/api/getCurrentGameState`), and the debug "fill grid" button. → **Chat and reconnect were added
right after** — see [`react-native-migration-handoff-3.md`](./react-native-migration-handoff-3.md) §1.
The debug fill-grid button remains intentionally web/e2e-only.

**Incidental cleanup:** removed unused Expo-template scaffold `src/components/app-tabs.tsx` +
`app-tabs.web.tsx` — they referenced a nonexistent `/explore` route and were the only thing failing
`tsc`. Pre-existing Prettier warnings remain on other untouched template files (`animated-icon`,
`themed-text`, etc.); the Step 4 files are all clean.
