# Handoff 11 — Unit tests for the app (`mobile/`)

Read `README.md` in this folder first. The app has **no unit tests today**.
It is covered by the e2e suite (Playwright, through the web build) and by
`npm run lint` (tsc + ESLint). The backend has Jest unit tests plus contract
tests (`backend/src/__tests__/`). The server → client payload shapes are
already type-checked on the app side through `@contracts/payloads` (see
CLAUDE.md, "Contract"), so **don't write tests that re-check payload shapes**.

Agreed scope (owner, 2026-12-20): **a few targeted tests for logic that e2e
can't reach well**, not component snapshots and not coverage for its own
sake. E2E already proves the screens work; these tests pin down the tricky
logic, run in seconds, and fail with a precise message.

## Before writing code

`mobile/AGENTS.md`: Expo has changed. Read the versioned docs for **SDK 56**
(https://docs.expo.dev/versions/v56.0.0/), in particular the unit testing
guide (`jest-expo`), before setting anything up. Don't go from memory of
older SDKs.

## Setup

- Runner: **Jest with the `jest-expo` preset**, at the version that matches
  Expo 56 (`npx expo install jest-expo jest @types/jest`). The app uses
  **npm** (`package-lock.json`); commit the lockfile.
- Add `"test": "jest"` to `mobile/package.json`. Put tests next to the code
  (`src/**/__tests__/*.test.ts(x)`) or in `mobile/src/__tests__/`; pick one
  and document it.
- `@/` and `@contracts/` are tsconfig paths. Jest needs a matching
  `moduleNameMapper` for `@/`. Tests should not import `@contracts` at
  runtime. Type imports are fine, because Babel strips them.
- ESLint: the test files must pass `npm run lint` (zero warnings). Add a
  Jest globals override in `mobile/eslint.config.js` for the test files if
  needed. `tsc` must see the Jest types: `mobile/` uses TS 6, where `types`
  defaults to `[]` (see the memory/handoff 9 notes), so tests may need
  `/// <reference types="jest" />` or a `types` entry. Check that
  `npm run lint` stays clean.
- `src/lib/storage.ts` picks localStorage on web and expo-secure-store on
  native. In tests, mock `@/lib/storage` with an in-memory `Map` rather than
  going through either.

## What to test (in priority order)

### 1. `src/api/client.ts` (highest value)

This is the auth client. A bug here logs users out, and e2e only hits the
happy path. Mock `global.fetch` and `@/lib/storage`. Reset the module
between tests (`jest.isolateModules` or `jest.resetModules`), because
`accessToken` and `refreshInFlight` are module-level state.

- **Single-flight refresh** (the reason this file is first): several
  concurrent `refresh()` calls, and several `apiFetch()` calls that all get a
  401 at once, send **exactly one** `POST /auth/refresh`, and all of them get
  the same token. Context: refresh tokens rotate, and the server treats a
  replayed token as theft and revokes the session. This was a real bug,
  found by e2e (see README, "App bugs the suite found"). The test should fail
  if the `refreshInFlight` sharing is removed: check this once by breaking
  it.
- After a refresh settles, the next `refresh()` sends a new request (the
  in-flight promise is cleared, including after a failure, thanks to
  `.finally`).
- `apiFetch`: attaches `Authorization: Bearer <token>`. On a 401 it
  refreshes once and retries once. When the refresh fails, it returns the
  original 401 without retrying. It never loops.
- `doRefresh`: no stored token gives `null` with no request. A non-OK
  response clears the stored refresh token. A rotated refresh token from the
  response is stored. A network error gives `null` and does **not** clear
  the stored token (current behaviour: offline shouldn't log you out; assert
  it so a change is deliberate).
- `login` / `register` / `registerGuest`: adopt tokens only on
  `res.ok && data.accessToken`. `registerGuest` sends the guest token as a
  Bearer header when there is one.
- `logout`: clears the token and the stored refresh token even when the
  request throws.

### 2. `src/lib/guestStorage.ts`

- `startupSession`, the full truth table: a registered session wins (even
  with a guest stored), a stored guest resumes unless `guestLoggedOut`, and
  everything else goes to `login`. Handoff 8's fix (guest logout) lives here.
- `createGuest` / `getGuestData` / `updateGuestStats` round trip through
  the mocked storage. `updateGuestStats` with no guest is a no-op.
  `clearGuestData` also clears the logged-out flag. Mock `expo-crypto`'s
  `randomUUID` if the preset doesn't.
- `isGuest`: `null`, `"guest-…"`, and a Mongo id.

### 3. `src/game/game-context.tsx`: selection and validation rules

There is **no reducer**: everything is `useState` plus `useCallback`
inside `GameProvider` (626 lines). The rules worth testing are pure logic
trapped inside hooks:

- `canSelectCell` / `selectCell`: orthogonal adjacency only, nothing
  selectable until this turn's letter is placed (`f9c5b05`), tapping the last
  cell pops it.
- `dragSelectCell`: append an adjacent cell, pop when dragging back onto the
  previous cell, ignore repeats and non-adjacent cells.
- `validate`: the messages for each failure.
- `applyGuestDelta` (bottom of the file): win/lose/draw bump the right
  counter, and the rating moves by `ratingChange`.
- `playerFrom`: a pre-game player (no score/words) maps to 0 and `[]`.

**Recommended approach:** move these into a plain module (e.g.
`src/game/selection.ts`, with functions that take `selectedCells`, `grid`
and the new-letter cell and return the next selection or an error) and keep
`GameProvider` calling them. Then test the module directly with no React.
Keep the behaviour identical: e2e (`e2e/specs/`) covers the game screen, so
run the game-related specs after the refactor. Rendering `GameProvider` with
a fake socket (`@testing-library/react-native`) is the alternative. It's
heavier and only worth it if the extraction gets messy; ask the owner first.

**Things found while writing this handoff; decide and note in the commit:**
- `validate` checks connectivity with `<= 1` on **both** axes, so it would
  accept diagonals. `canSelectCell`, `dragSelectCell` and the server
  (`backend/src/moveValidation.ts`) all require **orthogonal** steps. It's
  unreachable through the UI today, because selection never produces a
  diagonal step, but the extracted function should be orthogonal like the
  rest, with a test.
- The comment above `validate` says "The backend trusts the submitted
  cells/grid, so this gate matters." That's no longer true: the server
  validates every move against its own grid. Update the comment: the client
  check is now only for instant feedback.

### Not in scope

- Component/snapshot tests of screens (e2e plus visual snapshots cover them).
- Socket handlers in `GameProvider` beyond what the extraction above makes
  pure (e2e covers them end to end, and the contract types cover payloads).
- `auth-context.tsx`. It could come later if `startupSession` plus
  `client.ts` leave gaps.

## CI

Add an **"App unit tests"** job. A separate workflow
`.github/workflows/app-tests.yml` (on push/PR to `main`, like
`test.yml`), with Node 24, `npm ci` in `mobile/`, then `npm test`. Keep it
separate from the e2e job so it gives fast feedback and its own red/green
line. If handoff 10 is already done, follow the same coverage pattern there
(threshold plus run-summary table, no external service). Otherwise skip
coverage here.

## Docs to update

- `CLAUDE.md`, Development Commands: add an "App unit tests" line
  (`cd mobile && npm test`, what's covered, that it runs in CI).
- A short `mobile/README.md` section, or a `src/__tests__/README.md` like
  the backend's: how to run, the storage/fetch mocking pattern, and what
  belongs in unit tests vs e2e.
- This folder's `README.md`: remove row 11 and add a "Done and removed"
  note. Then delete this file.

## Done when

- `cd mobile && npm test` passes, and `npm run lint` is still clean.
- The single-flight test fails when `refreshInFlight` sharing is removed
  (checked once, then reverted).
- The game e2e specs still pass after the selection extraction (2 workers
  max: `npx playwright test e2e/specs/<game specs> --workers=2`).
- The new CI job is green on `main`.
- Owner conventions: push straight to `main`, but only when the owner asks.
  Never more than 2 Playwright workers locally.
