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
   [`data/dictionary.json.gz`](data/dictionary.json.gz). Your dev
   database is never touched.
3. **Compiles and starts the backend** (`tsc` → `backend/dist`, then
   `node dist/src/server.js`, exactly as production runs it; a type error fails
   the stack) on `http://localhost:4100` against that database, serving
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
create their (uniquely named) test accounts there.

> **Auth note:** the Expo web app keeps its refresh token in **localStorage**, not
> an httpOnly cookie. The `players` fixture logs in over HTTP and seeds the refresh
> token into localStorage (via `addInitScript`, only if none is stored yet) so the
> app boots authenticated — see `support/test.ts`.

Every test creates its own uniquely named users through the `players` fixture
(e.g. `alice_k3x9q@e2e.test`, password `password123`, rating 1000), so tests never
share accounts and can run in parallel.

## Running

All scripts live in the **root** `package.json`:

```bash
npm run test:e2e          # headless, all 3 browsers (chromium, firefox, webkit)
npm run test:e2e:headed   # run in a visible browser
npm run test:e2e:ui       # Playwright interactive UI mode
npm run test:e2e:debug    # step-through debugger
npm run test:e2e:smoke    # only @smoke-tagged tests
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
- **Parallel**: `fullyParallel: true`, `workers: 2`. Safe because every test creates
  its own unique users. Two workers is verified stable with `--repeat-each`;
  4 workers still shows rare WebKit flakes (a lobby press that does nothing,
  ~1 in 360 runs) and is too heavy for a dev machine, so don't raise it. The
  investigation notes and debugging recipe (pointer-event logging, reading
  traces without the UI) are in git history:
  `git show cb15edc:docs/handoffs/03-parallel-stress-flakes.md`.
- **Find Match** uses one server-wide queue, so `specs/matchmaking.spec.ts` runs in
  serial mode and on **Chromium only** (it's server logic; the other browsers cover
  the same UI elsewhere). Put any new Find Match test in that file.
- `retries`: 2 in CI, **0 locally** (a flaky test should fail loudly).
- `timeout: 60000` (60s/test), `actionTimeout: 15000`.
- Reporters: `list` + `html` locally; CI adds `github` annotations and JUnit
  (`test-results/junit.xml`).
- On failure: trace, screenshot and video are kept (`test-results/`).
- Projects: chromium, firefox, webkit. Locally all three run; CI runs Chromium
  only (`--project=chromium` in the workflow) to save CI minutes.

## CI

[`.github/workflows/e2e.yml`](../.github/workflows/e2e.yml) runs the suite on
**Chromium only** on every PR and push to `main` (to save CI minutes), inside
Microsoft's Playwright Docker image — same self-booting stack, no external
services. Firefox and WebKit run locally: `npm run test:e2e` runs all three, so
run it before pushing. It
also fails if `parsed_e2e_description.md` is stale. The HTML report is uploaded on
every run; traces/screenshots/videos on failure.

## Structure

```
e2e/
├── specs/                     # one file per feature area
│   ├── invite-game.spec.ts    # invite → accept → full game → stats (@smoke)
│   ├── matchmaking.spec.ts    # Find Match queue (@smoke, Chromium only, serial)
│   ├── game-end.spec.ts       # quitting, missed turns, forfeits, draw
│   ├── word-validation.spec.ts # rejected moves: client- and server-side checks
│   ├── auth.spec.ts           # real login/register/guest screens, guest → account
│   ├── reconnect.spec.ts      # reloading mid-game / in pre-game / with a sent invite
│   ├── country.spec.ts        # country detection, flags, passports
│   ├── lobby.spec.ts          # presence / logout, cancelling invites and pre-game
│   ├── chat.spec.ts           # in-game chat (wide layout)
│   ├── privacy.spec.ts        # no other player's email in any socket frame / API response
│   ├── keyboard.spec.ts       # Enter submits, Escape clears
│   └── admin.spec.ts          # admin access control
├── support/
│   ├── test.ts                # `test` with the `api` + `players` fixtures — import from here
│   ├── player.ts              # Player: user + browser context + all page objects
│   ├── visitor.ts             # Visitor: logged-out browser; playAsGuest() → Player
│   ├── api.ts                 # TestApi: seeding + /api/test/* calls
│   ├── flows.ts               # shared journeys (startGameByInvite, playScriptedGame, …)
│   ├── board.ts               # the scripted board + the CAT/DOG words played on it
│   ├── traffic.ts             # records what a page receives (Socket.io frames + XHR bodies)
│   └── elo.ts                 # expected rating changes: wins, draws, pre-game preview (independent copy of backend/src/elo.ts)
├── pages/                     # page objects: locators + actions + assertions
│   ├── LobbyPage.ts  PreGamePage.ts  GamePage.ts  GameEndPage.ts  ProfilePage.ts
│   ├── LoginPage.ts  SignUpPage.ts   # login/register/guest + guest sign-up
│   ├── AdminPage.ts                  # admin dashboard
├── env.ts                     # base/API URLs, shared by config + support
├── stack/start-stack.mts      # boots the isolated test stack (see above)
├── data/dictionary.json.gz    # word dictionary seeded into the test DB
├── e2e_description_generator.js   # generates parsed_e2e_description.md
├── parsed_e2e_description.md      # GENERATED — do not edit by hand
└── check_diff_e2e_scheme.js       # fails if the generated file is stale
```

### Writing a test

```ts
import { CAT } from "../support/board"
import { elo } from "../support/elo"
import { openLobbies, startGameByInvite } from "../support/flows"
import { expect, test } from "../support/test"

test("Quitting loses the game", async ({ players, api }) => {
  const alice = await players.create("alice")   // unique user, own context, logged in
  const bob = await players.create("bob")
  const rating = elo(bob.user.rating, alice.user.rating) // Bob will win

  await test.step("Alice and Bob start a game", async () => {
    await openLobbies(alice, bob)
    await startGameByInvite(alice, bob)          // Alice invites → she is player 1
  })

  await test.step("Alice quits", async () => {
    await alice.game.quit()
  })

  await test.step("Alice loses and Bob wins", async () => {
    await alice.end.expectOutcome({ result: "lose", ratingChange: rating.loser, reason: "You quit the game" })
    await bob.end.expectOutcome({ result: "win", ratingChange: rating.winner })
  })
})
```

Rules of thumb:

- **Logged-out flows:** `players.visitor()` gives a fresh context with nobody
  logged in (for the login/register/guest screens); `visitor.playAsGuest()`
  returns the guest as a `Player`, so the shared flows work for guests.
- **Fixtures, not manual setup.** `players.create(label, { rating?, country? })`
  gives a fresh, unique, logged-in user in its own browser context; contexts are
  closed by the fixture even when the test fails. `country` registers through the
  public endpoint with a `cf-ipcountry` header so the backend detects it.
- **Arrange through `api`, act through the UI.** `api.fillGrid`, `api.expireTurn`
  etc. skip slow or random setup; the behaviour under test always goes through
  the page objects.
- **No fixed sleeps.** To assert something *didn't* happen, check server state
  (`expect.poll(() => api.matchmakingQueue())`) or an observable UI state.
- **No magic numbers.** Rating changes come from `elo()` / `eloDraw()` / `eloPreview()`; scripted words and
  scores from `support/board.ts`.
- **Step titles are literal strings** (no template literals): the description
  generator reads them.
- Selectors are `testID`s on the React Native components (rendered as
  `data-testid`); keep them in `pages/*.ts`, not in specs.

### The scripted board

`api.fillGrid(gameId)` (or `loadScriptedBoard`) loads a fixed board with exactly
two empty cells, [0][0] and [4][4], and scores 45–42 in player 1's favour. Player 1
plays `CAT` (places C at [0][0]), player 2 plays `DOG` (places G at [4][4]); the
board is then full and player 1 wins 48–45. `playScriptedGame(api, p1, p2)` does
all of that.

`fillGrid(gameId, history)` / `loadScriptedBoard(api, p1, p2, history)` can also
load game history: words each player already played (`words: { player2: ["CAT"] }`)
and the starting word (`startingWord`). `board.ts` also defines moves the
server rejects (`NOT_A_WORD`, `RADON` as a starting word). The player who invites (or queues first) is player 1 and moves first.

## Test-only backend endpoints (`/api/test/*`)

The backend exposes a small `testRouter` (in `backend/src/server.ts`). It is
**opt-in**: it returns 404 unless `ENABLE_TEST_ROUTES=true`, and can never be
enabled when `NODE_ENV=production` (see `backend/src/runtimeFlags.ts`). The e2e
stack switches it on.

- `GET /api/test/games` — every live game (`api.gameIdFor`, `api.fillGrid`).
- `GET /api/test/matchmaking` — user ids in the Find Match queue (`api.matchmakingQueue`).
- `POST /api/test/seedUser` — upsert a user, optionally with `role: "admin"` (`api.seedUser`); returns `userId`.
- `POST /api/test/updateGameState` — overwrite an active game's state (`api.fillGrid`).
- `POST /api/test/expireTurn` `{ gameId }` — force the current turn to expire
  instead of waiting out the 90s timer (`api.expireTurn`).

## Linting

`npm run lint:e2e` type-checks the suite (root `tsconfig.json`, strict) and runs
ESLint with `eslint-plugin-playwright` (`eslint.config.mjs`). It fails on
un-awaited actions/assertions, `waitForTimeout`, conditionals in tests and
leftover `.only`/`.skip`. Page-object methods named `expect*()` count as
assertions. CI runs it before the tests.

## Generated test description

`npm run test:e2e:desc` regenerates `parsed_e2e_description.md` from the specs —
a human-readable summary of what each test covers. Re-run it after changing the
specs; treat the `.md` as a build artifact, not a hand-edited doc.

## Conventions

- When you change what the UI displays, **update the specs and page objects** to
  match — keep selectors in `pages/*.ts` rather than inline in the spec.
