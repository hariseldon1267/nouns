# Handoff 20 — Game state as a reducer (`mobile/src/game/`)

Read `README.md` in this folder first, and `mobile/README.md`, "Unit tests"
(how the app's unit tests are set up: jest-expo, `@jest/globals`, coverage
gate on the tested files only).

## Why

`GameProvider` (`mobile/src/game/game-context.tsx`, ~600 lines) holds about
20 `useState` values, and each socket handler sets several of them directly.
The rules ("what happens to the game state on event X") are closures inside a
`useEffect`, so the only ways to test them are e2e (slow, happy paths) or
rendering the provider with a fake socket (component tests, which the owner
decided against on 2026-12-26: they mostly test mocks and break on refactors).

Recent bugs touched exactly this logic (a result lost while reconnecting,
`62adde4`, whose fix made the app ignore a `game-ended` for a game it has
already left), and e2e found them slowly. A pure reducer lets plain unit
tests pin those rules down, the same way `src/game/selection.ts` did for the
board rules in handoff 11.

Agreed with the owner (2026-12-26): **reducer + unit tests, no component
tests**. Not urgent: e2e already covers these paths.

## What to build

### 1. `src/game/game-state.ts` (pure, no React)

- `GameState`: everything `GameProvider` keeps in `useState` today (phase,
  gameId, grid, player1/2, turnPlayerId, opponentReady, ratingChanges,
  lastNewLetterCell, highlightCells, wordDefinitions, result, endReason,
  ratingChange, wordError, selectedCells, newLetterCell, lastSubmittedWord,
  messages, unreadCount, chatOpen), plus `initialGameState`.
- `GameAction`: a discriminated union, one action per thing that happens:
  - **Server events**: `pre-game`, `opponent-ready`, `pre-game-cancelled`,
    `game-start`, `game-state-update`, `turn-expired`,
    `submit-word-failure`, `game-ended`, `chat-received`. Payload types from
    `@contracts/payloads` (type imports only).
  - **Restore on (re)connect**: `restored` with the
    `CurrentGameStateResponse` **and the current user id** (the reducer
    needs it to pick the opponent for `opponentReady`). Covers both branches:
    pre-game (not both ready) and in-game.
  - **Player input**: `cell-tapped`, `cell-dragged` (call `tapCell` /
    `dragOverCell` from `selection.ts`; pass `isMyTurn`, or the user id, in
    the action, since `currentUserId` comes from `useAuth`), `letter-placed`,
    `selection-reset`, `word-error` (client validation message).
  - **Lobby / chat / timeouts**: `left-pre-game` (backToLobby),
    `returned-to-lobby`, `chat-opened`, `chat-closed`,
    `highlight-expired`, `word-error-expired`.
- `gameReducer(state, action): GameState`. Return the **same object** when an
  action changes nothing (e.g. `game-ended` for another game), so tests can
  assert `toBe(state)` and React skips the render.
- `playerFrom`/`emptyPlayer` stay in `players.ts`; `emptyGrid` can move here.

### 2. `GameProvider` becomes thin

- One `useReducer(gameReducer, initialGameState)`. Socket handlers dispatch
  and keep only the side effects.
- **Side effects stay in the provider**: the turn timer (`setInterval`),
  the highlight and word-error timeouts (they dispatch `highlight-expired` /
  `word-error-expired`), `socket.emit`, `apiFetch` in the restore effect,
  `refreshUserData()` on return to lobby.
- `remainingTime` can stay a separate `useState` driven by the interval
  (it's a timer readout, not game rules). Moving it into the reducer as a
  `tick` action is fine too; pick one and say why in the commit.
- **Refs**: `gameIdRef` and `chatOpenRef` go away (the reducer sees the
  current state). The restore effect is async and checks the phase after
  `await`, so it still needs the latest state: keep a `useLatest(state)` ref
  for that one.
- `isMyTurn` and `word` stay derived values (`wordOf` from `selection.ts`).
- **`useGame()` keeps exactly the same value shape**, so no screen changes
  (`game.tsx`, `index.tsx`, `PreGameView`, `ChatPanel`, `GameBoard`,
  `SubmittedWords`).
- Drag: `dispatch` is always applied to the latest state, so a fast drag
  still chains correctly (that's what the functional `setSelectedCells`
  update did).
- Clean up the file's header comment while there: it still says it mirrors
  `frontend/pages/index.tsx` (deleted in handoff 4).

### 3. Tests: `src/game/__tests__/game-state.test.ts`

Add `src/game/game-state.ts` to `collectCoverageFrom` in
`mobile/jest.config.js`. Plain function calls, no rendering. At least:

- `pre-game`: sets players and rating preview, resets result, grid and turn
  input, phase `preGame`.
- `game-start`: phase `inGame`, clears last word, highlights, definitions,
  chat.
- `game-state-update`: takes grid, turn, players and chat history, **clears
  the turn input**, sets highlight cells (empty list → no highlights).
- `turn-expired`: switches the turn and clears the turn input (selection and
  placed letter).
- `game-ended`: **ignored for another gameId** (`toBe(state)`); otherwise
  result, reason, rating change, chat closed and emptied.
- `chat-received`: appended; unread counts only while the chat is closed;
  `chat-opened` zeroes it.
- `restored`: pre-game branch (opponent's `isReady` picked by user id, for
  either player slot) and in-game branch.
- `letter-placed`: only once per turn, uppercased, first character only;
  `selection-reset` removes the placed letter from the grid.
- `pre-game-cancelled`, `left-pre-game`, `returned-to-lobby`: back to idle;
  `returned-to-lobby` resets everything to the initial state.
- `highlight-expired` / `word-error-expired` clear only their own field.

Check once that the `game-ended` gameId test fails when the check is
removed (then revert), as handoff 11 did for single-flight refresh.

## Done when

- `cd mobile && npm test` and `npm run lint` pass; coverage gate still met.
- Game e2e specs pass after the refactor (Chromium only, 2 workers max):
  `npx playwright test e2e/specs/word-validation.spec.ts e2e/specs/game-end.spec.ts e2e/specs/invite-game.spec.ts e2e/specs/keyboard.spec.ts e2e/specs/phone.spec.ts e2e/specs/reconnect.spec.ts e2e/specs/chat.spec.ts --project=chromium --project=mobile-chrome --workers=2`
- App Unit Tests, Backend Tests and E2E Tests workflows green on `main`.
- Docs: `mobile/README.md` ("Layout" and "Unit tests": `game-state.ts`),
  `CLAUDE.md` (file tree + "App unit tests" line), this folder's README
  (remove row 20, add a "Done and removed" note), then delete this file.
- Owner conventions: push straight to `main`, only when the owner asks.

## Not in scope

- Component tests of `GameProvider` or screens (owner's decision, above).
- `auth-context.tsx` and `use-lobby.ts`: the same pattern could apply later
  if they grow tricky; not now.
- Behaviour changes. If the refactor exposes a bug, fix it in its own commit
  with a test, or note it for the owner.
