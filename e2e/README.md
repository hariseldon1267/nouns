# E2E Tests (Playwright)

End-to-end tests for the Wordy game. Most specs drive **two (sometimes three)
real browser contexts** to simulate separate users playing against each other
over Socket.io.

> For agents: this file is the source of truth for *how to run* the suite — you
> shouldn't need to scan the test code just to run it.

## Prerequisites — the runner does NOT start anything for you

`playwright.config.ts` (at the **repo root**) has **no `webServer` block**, so the
app must already be running before you invoke the tests. Tests hit
`baseURL: http://localhost:3000`.

In separate terminals, from the repo root:

```bash
npm run dev:backend     # Express + Socket.io backend on http://localhost:4000
npm run dev:frontend    # Next.js frontend on http://localhost:3000
```

The browser drives the frontend at `:3000` (`baseURL`); the helpers call the
backend API directly at `:4000` (login, plus the test-only `/api/test/seedUser`
and `/api/test/deleteUser` endpoints). Both servers must be up.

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
pre-game ready up → game (the `debugFillGridButton` fills the grid so a word can
be submitted immediately) → game end (win/lose + rating change) → back to lobby.

## Generated test description

`npm run test:e2e:desc` regenerates `parsed_e2e_description.md` from the specs —
a human-readable summary of what each test covers. Re-run it after changing the
specs; treat the `.md` as a build artifact, not a hand-edited doc.

## Conventions

- When you change what the UI displays, **update the specs and page objects** to
  match — keep selectors in `pages/*.ts` rather than inline in the spec.
