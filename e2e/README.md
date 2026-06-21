# E2E Tests (Playwright)

End-to-end tests for the Wordy game. Most specs drive **two (sometimes three)
real browser contexts** to simulate separate users playing against each other
over Socket.io.

> For agents: this file is the source of truth for *how to run* the suite — you
> shouldn't need to scan the test code just to run it.

## Prerequisites — the runner does NOT start anything for you

`playwright.config.ts` (at the **repo root**) has **no `webServer` block**, so the
app must already be running before you invoke the tests. Tests drive the **Expo
web (React Native Web) app** at `baseURL: http://localhost:8081` — the new
frontend in `mobile/`, not the old Next.js `frontend/`.

In separate terminals:

```bash
cd backend && npm run dev    # Express + Socket.io backend on http://localhost:4000
cd mobile  && npm run web     # Expo web (React Native Web) on http://localhost:8081
```

The browser drives the Expo web app at `:8081` (`baseURL`); the helpers call the
backend API directly at `:4000` (login, plus the test-only `/api/test/*`
endpoints). Both servers must be up.

> **Auth note:** the Expo web app keeps its refresh token in **localStorage**, not
> an httpOnly cookie. `apiLogin` logs in over HTTP and seeds the refresh token into
> localStorage (via `addInitScript`) so the app boots authenticated — see the
> helper for details.

The backend needs a MongoDB with the **word dictionary** seeded:

```bash
cd backend
npx ts-node dbscript.ts     # seed the 41k-word dictionary (run once)
```

You do **not** need to pre-seed users: each spec seeds/cleans its own test
accounts in `test.beforeEach` via the `seedUser` helper (john/jane/testplayer,
all `password123`, rating 1000). The country test creates + deletes its own
`*_country@test.com` users.

## Running

All scripts live in the **root** `package.json`:

```bash
npm run test:e2e          # headless, all 3 browsers (chromium, firefox, webkit)
npm run test:e2e:headed   # run in a visible browser
npm run test:e2e:ui       # Playwright interactive UI mode
npm run test:e2e:debug    # step-through debugger
```

Pass-through flags (everything after `--` goes to `playwright test`):

```bash
npm run test:e2e -- --project=chromium             # one browser instead of all 3
npm run test:e2e -- -g "Quit"                      # tests whose title matches
npm run test:e2e -- --headed --project=chromium -g "Invite, accept, play"
```

View the HTML report after a run:

```bash
npx playwright show-report
```

## Config (`playwright.config.ts`, repo root)

- `testDir: ./e2e`
- **Serial only**: `workers: 1`, `fullyParallel: false` — the shared backend
  cannot handle parallel games. Don't try to parallelize.
- `retries: 1`, `timeout: 60000` (60s/test), `actionTimeout: 15000`.
- `reporter: 'html'`, `trace: 'on-first-retry'`.
- Projects: chromium, firefox, webkit.

## Structure

```
e2e/
├── game-flow.spec.ts          # all current specs
├── helpers/
│   └── index.ts               # re-exports `test`/`expect` + API helpers (below)
├── pages/                     # Page Object Models
│   ├── LobbyPage.ts
│   ├── PreGamePage.ts
│   ├── GamePage.ts
│   └── GameEndPage.ts
├── e2e_description_generator.js   # generates parsed_e2e_description.md
├── parsed_e2e_description.md      # GENERATED — do not edit by hand
└── check_diff_e2e_scheme.js
```

### Helpers (`import { ... } from "./helpers"`)

- `test`, `expect` — re-exported Playwright primitives (import from here).
- `apiLogin(context, email, password)` → returns a logged-in `Page` for that
  browser context (logs in via API, skips the login UI).
- `seedUser({ email, userName, password, rating, wins, losses, draws })` —
  upsert a user directly. Used in `beforeEach`.
- `deleteUser(email)` — remove a user.
- `registerUser(context, { email, password, userName })` — register via API.
- `getGameIdForPlayer(context, emailOrUserName)` → the id of the active game
  containing that player (reads `GET /api/debug/games`).
- `expireTurn(context, gameId)` — force the current turn to expire instead of
  waiting out the 90s timer (see "Test-only backend endpoints" below).
- `fillGrid(context, gameId)` — fill the board with a deterministic grid + scores
  (45/42, two empty cells) so a winning word can be submitted immediately. Replaces
  the old in-UI `[DEBUG] Fill Grid` button, which was **not** ported to the mobile
  app; uses `POST /api/test/updateGameState` under the hood.

### Typical test shape

```ts
import { test, expect, apiLogin, seedUser } from "./helpers"
import { LobbyPage } from "./pages/LobbyPage"

test("...", async ({ browser }) => {
  const ctx1 = await browser.newContext()
  const ctx2 = await browser.newContext()
  const player1 = await apiLogin(ctx1, "john@test.com", "password123")
  const player2 = await apiLogin(ctx2, "jane@test.com", "password123")
  // ...drive LobbyPage / PreGamePage / GamePage / GameEndPage...
  await ctx1.close(); await ctx2.close()
})
```

Game flow exercised by the specs: lobby → invite/accept (or Find Match) →
pre-game ready up → game (`fillGrid(ctx, gameId)` fills the grid so a word can be
submitted immediately) → game end (win/lose + rating change) → back to lobby.

Selectors are `testID`s on the React Native components (react-native-web renders
`testID` as `data-testid`, matched by `getByTestId`). The board exposes the grid
as `game-grid` and each cell as `cell-{row}-{col}` (on both the empty-cell
TextInput and the filled-cell Pressable). Profile actions (country / passports)
live on the **profile screen**, reached from the lobby via the stats card
(`LobbyPage.openProfile()`).

## Test-only backend endpoints (`/api/test/*`)

The backend exposes a small `testRouter` (in `backend/src/server.ts`) that is
**guarded — it returns 404 when `NODE_ENV=production`**, so it's only usable
against the dev backend. It lets tests bypass real-world waits and set up state
directly. Current endpoints:

- `POST /api/test/seedUser` — upsert a user (used by `seedUser`).
- `POST /api/test/deleteUser` — delete a user (used by `deleteUser`).
- `POST /api/test/updateGameState` — overwrite an active game's state.
- `POST /api/test/expireTurn` `{ gameId }` — force the current turn to expire
  (used by `expireTurn`). Backed by `WebSocketManager.forceTurnExpiry()`.

### Pattern: skipping the 90s turn timer

A real missed turn takes 90s, which is too slow/flaky for e2e. Instead of racing
a shortened timer, force the expiry deterministically:

```ts
const gameId = await getGameIdForPlayer(player1Context, "john@test.com")
await expireTurn(player1Context, gameId)   // player whose turn it is "misses"
// assert the "---" placeholder via the page object:
await expect(p1Game.missedTurns("player1")).toHaveCount(1)
```

`GamePage` exposes `player1Words` / `player2Words` columns (testids
`words-player1` / `words-player2`) and `missedTurns("player1"|"player2")`
(the `missed-turn` rows within a column).

> ⚠️ The dev backend runs under `ts-node` with **no watch/reload**. If you add or
> change a `/api/test/*` endpoint (or any backend code), **restart the backend**
> (`cd backend && npm run dev`) before re-running e2e — otherwise the running
> server still has the old code. The Expo web dev server (`npm run web`)
> hot-reloads, so UI/testID changes are picked up automatically.

## Generated test description

`npm run test:e2e:desc` regenerates `parsed_e2e_description.md` from the specs —
a human-readable summary of what each test covers. Re-run it after changing the
specs; treat the `.md` as a build artifact, not a hand-edited doc.

## Conventions

- When you change what the UI displays, **update the specs and page objects** to
  match — keep selectors in `pages/*.ts` rather than inline in the spec.
