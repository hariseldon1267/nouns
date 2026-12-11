# E2E Tests (Playwright)

End-to-end tests for the Wordy game. Most specs drive **two (sometimes three)
real browser contexts** to simulate separate users playing against each other
over Socket.io.

> For agents: this file is the source of truth for *how to run* the suite — you
> shouldn't need to scan the test code just to run it.

## How the suite runs: a fresh, isolated stack per run

You don't start anything by hand. `playwright.config.ts` has a `webServer` that
runs [`e2e/stack/start-stack.mts`](stack/start-stack.mts), which:

1. **Builds the web app** (`expo export -p web` → `mobile/dist`) — the same static
   bundle production serves, not the Metro dev server.
2. **Starts a throwaway in-memory MongoDB** (`mongodb-memory-server`) and seeds the
   41k-word dictionary (with definitions) from
   [`fixtures/dictionary.json.gz`](fixtures/dictionary.json.gz). Your dev
   database is never touched.
3. **Starts the backend** on `http://localhost:4100` against that database, serving
   the web build **same-origin** (like production) with the test-only
   `/api/test/*` routes enabled (`ENABLE_TEST_ROUTES=true`).

Playwright waits for `/login` to respond, runs the specs, then shuts the stack
down (SIGTERM → backend + MongoDB stopped). First run downloads a MongoDB binary
(cached in `~/.cache/mongodb-binaries`).

Requirements: Node 24+ (runs the `.mts` launcher natively), dependencies
installed in the root, `backend/` and `mobile/`, and Playwright browsers
(`npx playwright install`).

### Faster local reruns

The web build is the slow part (~30s). Keep a stack running in one terminal and
Playwright reuses it (`reuseExistingServer` is on outside CI):

```bash
npm run e2e:stack                          # terminal 1: build + boot, stays up
npm run test:e2e -- --project=chromium     # terminal 2: reruns hit the running stack
E2E_SKIP_WEB_BUILD=1 npm run e2e:stack     # reuse the existing mobile/dist build
```

Restart the stack after changing backend or app code; it serves a build, so it
doesn't hot-reload.

### Running against servers you started yourself

To iterate on UI against the Expo dev server, point the suite at external
servers and Playwright starts nothing:

```bash
cd backend && ENABLE_TEST_ROUTES=true npm run dev    # API on :4000
cd mobile  && npm run web                             # Expo web on :8081
E2E_BASE_URL=http://localhost:8081 E2E_API_URL=http://localhost:4000 npm run test:e2e
```

Note this uses whatever database the backend points at (your dev DB): the specs
reseed/delete their test accounts there.

> **Auth note:** the Expo web app keeps its refresh token in **localStorage**, not
> an httpOnly cookie. `apiLogin` logs in over HTTP and seeds the refresh token into
> localStorage (via `addInitScript`) so the app boots authenticated — see the
> helper for details.

Each spec seeds its own test accounts in `test.beforeEach` via `seedUser`
(john/jane/testplayer, all `password123`, rating 1000). The country test creates +
deletes its own `*_country@test.com` users.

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

- `testDir: ./e2e`; URLs come from [`env.ts`](env.ts) (`E2E_PORT`, `E2E_BASE_URL`,
  `E2E_API_URL`).
- **Serial**: `workers: 1`, `fullyParallel: false` — matchmaking and the online
  list are global on the backend, and specs share the seeded accounts.
- `retries`: 2 in CI, **0 locally** (a flaky test should fail loudly).
- `timeout: 60000` (60s/test), `actionTimeout: 15000`.
- Reporters: `list` + `html` locally; CI adds `github` annotations and JUnit
  (`test-results/junit.xml`).
- On failure: trace, screenshot and video are kept (`test-results/`).
- Projects: chromium, firefox, webkit.

## CI

[`.github/workflows/e2e.yml`](../.github/workflows/e2e.yml) runs the whole suite on
every PR and push to `main` — same self-booting stack, no external services. The
HTML report is uploaded as an artifact on every run; traces/screenshots/videos
on failure.

## Structure

```
e2e/
├── game-flow.spec.ts          # all current specs
├── env.ts                     # base/API URLs, shared by config + helpers
├── stack/start-stack.mts      # boots the isolated test stack (see above)
├── fixtures/dictionary.json.gz  # word dictionary seeded into the test DB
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
  containing that player (reads `GET /api/test/games`).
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

The backend exposes a small `testRouter` (in `backend/src/server.ts`). It is
**opt-in**: it returns 404 unless `ENABLE_TEST_ROUTES=true`, and can never be
enabled when `NODE_ENV=production` (see `backend/src/runtimeFlags.ts`). The e2e
stack switches it on. It lets tests bypass real-world waits and set up state
directly. Current endpoints:

- `GET /api/test/games` — every live game (used by `getGameIdForPlayer`/`fillGrid`).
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

## Generated test description

`npm run test:e2e:desc` regenerates `parsed_e2e_description.md` from the specs —
a human-readable summary of what each test covers. Re-run it after changing the
specs; treat the `.md` as a build artifact, not a hand-edited doc.

## Conventions

- When you change what the UI displays, **update the specs and page objects** to
  match — keep selectors in `pages/*.ts` rather than inline in the spec.
