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
npm run test:e2e          # headless, every project (3 desktop browsers + 2 phones)
npm run test:e2e:headed   # run in a visible browser
npm run test:e2e:ui       # Playwright interactive UI mode
npm run test:e2e:debug    # step-through debugger
npm run test:e2e:smoke    # only @smoke-tagged tests
npm run test:e2e:visual   # screenshot comparisons, in Docker (see Visual regression)
npm run test:e2e:visual:update  # re-render the screenshot baselines, in Docker
```

Pass-through flags (everything after `--` goes to `playwright test`):

```bash
npm run test:e2e -- --project=chromium             # one project instead of all of them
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
- Projects: `chromium`, `firefox`, `webkit` (desktop, **wide layout**) and
  `mobile-chrome` (Pixel 7), `mobile-safari` (iPhone 14) for the **phone layout**
  — see [Phone layout](#phone-layout). Locally all five run; CI runs `chromium`
  and `mobile-chrome` only, to save CI minutes.
- `expect.toHaveScreenshot`: `stylePath` hides dynamic content while a screenshot
  is taken (see [Visual regression](#visual-regression)).

## CI

[`.github/workflows/e2e.yml`](../.github/workflows/e2e.yml) runs the suite on
**desktop and phone Chromium** (`chromium`, `mobile-chrome`, to save CI minutes)
as the last job of the `CI` pipeline ([`ci.yml`](../.github/workflows/ci.yml)),
on every PR and push to `main`, once the backend and app unit tests have passed
(or on its own from the Actions tab: *E2E Tests → Run workflow*), inside Microsoft's Playwright Docker image — same
self-booting stack, no external services. It sets `E2E_VISUAL=1`, so the
screenshot comparisons run there too. Firefox and WebKit run locally:
`npm run test:e2e` runs every project, so run it before pushing. It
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
│   ├── chat.spec.ts           # in-game chat (both layouts), read-only after the game
│   ├── rematch.spec.ts        # rematch from the result screen; leaving withdraws it
│   ├── privacy.spec.ts        # no other player's email in any socket frame / API response
│   ├── keyboard.spec.ts       # Enter submits, Escape clears
│   ├── admin.spec.ts          # admin access control
│   ├── phone.spec.ts          # phone layout only: chat badge, tapping, drag-select
│   ├── a11y.spec.ts           # axe-core: no serious/critical violations (both layouts)
│   ├── security-headers.spec.ts # CSP + headers sent; an injected script is blocked (CSP watch's positive control)
│   ├── visual.spec.ts         # screenshot comparisons (@visual, Docker/CI only)
│   └── visual.spec.ts-snapshots/  # their baselines, one per screen per project
├── support/
│   ├── test.ts                # `test` with the `api` + `players` fixtures — import from here
│   ├── player.ts              # Player: user + browser context + all page objects
│   ├── visitor.ts             # Visitor: logged-out browser; playAsGuest() → Player
│   ├── api.ts                 # TestApi: seeding + /api/test/* calls
│   ├── flows.ts               # shared journeys (startGameByInvite, playScriptedGame, …)
│   ├── board.ts               # the scripted board + the CAT/DOG words played on it
│   ├── traffic.ts             # records what a page receives (Socket.io frames + XHR bodies)
│   ├── layout.ts              # wide/phone breakpoint (mirrors the app's useLayout)
│   ├── a11y.ts                # axe run + rules switched off (with reasons)
│   ├── csp.ts                 # records CSP violations per context; the players fixture fails a test that saw one
│   ├── deploy.ts              # deployFreshBackend(): a second backend on the stack's DB, for "survives a deploy" specs
│   ├── visual.ts              # toHaveScreenshot() masks
│   ├── screenshot.css         # hides names/clock/online list while screenshotting
│   └── elo.ts                 # expected rating changes: wins, draws, pre-game preview (independent copy of backend/src/elo.ts)
├── pages/                     # page objects: locators + actions + assertions
│   ├── LobbyPage.ts  PreGamePage.ts  GamePage.ts  GameEndPage.ts  ProfilePage.ts
│   ├── LoginPage.ts  SignUpPage.ts   # login/register/guest + guest sign-up
│   ├── AdminPage.ts                  # admin dashboard
├── env.ts                     # base/API URLs, shared by config + support
├── stack/start-stack.mts      # boots the isolated test stack (see above)
├── visual-docker.sh           # runs the visual specs in the Playwright Docker image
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
- **Regenerate the description with every spec change.** Adding, renaming or
  removing a test or a `test.step` changes `parsed_e2e_description.md`: run
  `npm run test:e2e:desc` and commit the file in the same commit. CI's e2e job
  runs `npm run test:e2e:desc:check` first and fails on a stale file before a
  single test runs.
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

## Phone layout

The app has two layouts (`useLayout()` in `mobile/src/hooks/use-layout.tsx`,
breakpoint 900px; `support/layout.ts` mirrors it). The desktop projects test the
wide one; `mobile-chrome` and `mobile-safari` test the phone one, where chat is a
modal behind a "Chat" button with an unread badge, the lobby is one scrolling
column with logout pinned at the bottom, and the board is played by touch.

The phone projects don't rerun the whole suite. They run tests tagged `@smoke`,
`@phone` or `@visual` (`grep` on the project) and skip the Find Match spec:

- `@smoke` journeys, `@phone`-tagged tests elsewhere (chat, logout, a11y);
- `specs/phone.spec.ts`: phone-only tests (unread badge, building a word with
  `tap()` and with one drag across the board — the `GameBoard` pan gesture). The
  desktop projects ignore this file.

Page objects hide the difference: `game.openChat()` opens the modal on a phone and
does nothing on a wide screen (chat is always shown there); `game.sendChat()`
opens it first. `game.tapPath()` / `game.dragPath()` are the touch alternatives to
`selectPath()`.

## Visual regression

`specs/visual.spec.ts` (`@visual`) compares screenshots of the login screen,
lobby, pre-game, game and game-end banner, on `chromium` (wide) and
`mobile-chrome` (phone): ten baselines in `specs/visual.spec.ts-snapshots/`.

- **Dynamic content is hidden**, not just masked: `support/screenshot.css`
  (the config's `stylePath`) gives generated names and the turn clock a fixed
  width and transparent text, and removes the online-users list (other tests'
  players come and go). A mask alone is sized to the element, so a name's
  varying width would still move pixels. `support/visual.ts` masks the same
  elements so the baseline shows what was left out. The game screens load the
  scripted board, so the random starting word never shows.
- **Baselines are rendered in the Playwright Docker image**
  (`mcr.microsoft.com/playwright:v<version>-noble`, the one CI uses), because
  fonts and anti-aliasing differ between machines. So the visual spec only runs
  with `E2E_VISUAL=1`, which CI and the scripts below set; a plain
  `npm run test:e2e` skips it on any OS.

```bash
npm run test:e2e:visual                  # compare against the baselines (Docker)
npm run test:e2e:visual:update           # re-render them after a deliberate UI change
npm run test:e2e:visual -- -g "Lobby"    # extra args go to playwright test
```

Both need Docker. `e2e/visual-docker.sh` mounts the repo, uses its installed
`node_modules`, runs as your user and shares the host network, so a stack started
with `npm run e2e:stack` is reused (otherwise it boots one inside the container).
After `:update`, look at the changed PNGs (`git diff --stat`, open them) before
committing: they are the new expected UI. If CI fails on a screenshot, its HTML
report shows expected / actual / diff.

## Accessibility

`specs/a11y.spec.ts` runs [axe-core](https://github.com/dequelabs/axe-core)
(`@axe-core/playwright`) on the login screen, lobby and game screen, in every
project (both layouts), and fails on any **serious** or **critical** violation;
the assertion lists each rule, its help text and the offending elements.

A finding is fixed in the app (`accessibilityLabel`, `accessibilityRole`,
colours), not hidden. If one has to wait, add its rule id to `KNOWN_ISSUES` in
`support/a11y.ts` with a comment saying why — never switch a rule off silently.
The first run found a missing page `<title>`, unlabelled empty board cells and
low-contrast blue/green buttons; all were fixed, so the list is empty.

## Content-Security-Policy

The backend sends an enforcing CSP (`backend/src/securityHeaders.ts`). A
blocked resource often leaves the page looking fine, so **every test watches
for violations**: `support/csp.ts` forwards the browser's
`securitypolicyviolation` events from every page of every context the
`players` fixture creates, and the fixture fails the test if any arrived.
`specs/security-headers.spec.ts` is the positive control: it injects a script,
checks it didn't run, and takes the violation it caused (`takeCspViolations`),
so the watch is known to work. A violation is fixed by changing the app or the
policy on purpose, never by switching the watch off.

## Surviving a deploy

A deploy is a new backend process with nothing in memory, on the same
database. The stack's backend serves both workers' tests, so it can't be
restarted mid-run; `deployFreshBackend()` (`support/deploy.ts`) starts a second
one on the stack's database instead, on a free port from the OS (two specs
may deploy at once), and the spec
points a browser at it (`page.goto(`${deployed.url}/`)`). Cookies ignore the
port, so the browser's refresh cookie works there. The stack leaves the
backend's settings in `<tmpdir>/wordy-e2e-stack-<port>.json` (removed when it
stops). Specs using it skip themselves against `E2E_BASE_URL` servers, and stop
the second backend in a `finally`. Example: "A guest survives a deploy" in
`specs/auth.spec.ts`.

A spec that carries a **running game** across must first make the stack's
backend let go of it (`api.releaseGame(gameId)`), as a real shutdown would:
that backend keeps running and still holds the game in memory, and its turn
timer would expire the turn and save over the new backend's state. Every player
of the game must then move to the new backend. Example: "Mid-game, a deploy
leaves the game playable" in `specs/reconnect.spec.ts`.

A **real restart** without reloading: play on a backend of your own
(`deployFreshBackend()`, pages opened on its URL, `api.onBackend(url)` for the
test-only routes), `stop()` it (SIGTERM: it saves its games and closes the
sockets), then `deployFreshBackend({ port })` on the same port. The open pages
reconnect by themselves; wait for that with `Traffic.expectSocketEventSince`
(the server re-sends the board) before playing on. Example: "Mid-game, a
backend restart is invisible" in `specs/reconnect.spec.ts`. A backend a test
leaves running (a timed-out test never reaches its `finally`) is stopped by an
automatic fixture (`stopDeployedBackends` in `support/test.ts`).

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
- `POST /api/test/releaseGame` `{ gameId }` — the backend lets go of one game
  the way a shutdown does: timer stopped, saved to the database, dropped from
  memory (`api.releaseGame`). Call it before `deployFreshBackend()` in a
  "survives a deploy" spec, since the stack's backend keeps running.

## Linting

`npm run lint:e2e` type-checks the suite (root `tsconfig.json`, strict) and runs
ESLint with `eslint-plugin-playwright` (`eslint.config.mjs`). It fails on
un-awaited actions/assertions, `waitForTimeout`, conditionals in tests and
leftover `.only`/`.skip`. Page-object methods named `expect*()` count as
assertions. CI runs it before the tests.

## Generated test description

`npm run test:e2e:desc` regenerates `parsed_e2e_description.md` from the specs —
a human-readable summary of what each test covers. Re-run it after changing the
specs and commit it with them (`npm run test:e2e:desc:check` is the CI check, and it fails on a
stale file); treat the `.md` as a build artifact, not a hand-edited doc.

## Conventions

- When you change what the UI displays, **update the specs and page objects** to
  match — keep selectors in `pages/*.ts` rather than inline in the spec.
