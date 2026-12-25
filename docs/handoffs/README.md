# Handoffs

Work handed to follow-up sessions: e2e improvements (2–4), app bugs the e2e
suite found (5–8), app unit tests (11), game state as a reducer (20). None
are open.

## Background: the e2e rework

The e2e suite was reworked in Dec 2026 to look and behave like a professional
QA-automation project (the owner is applying for QA Automation roles, so the
suite doubles as a portfolio piece). This folder hands the remaining work to
follow-up sessions. Each file is self-contained: read **this page first**, then
the one you're picking up.

## Already done (don't redo)

Commits `50f0e78` … `134b837` on `main`:

- **Isolated stack**: Playwright's `webServer` runs `e2e/stack/start-stack.mts` —
  Expo web export + in-memory MongoDB (dictionary from `e2e/data/`) + backend on
  :4100 serving the build same-origin with `ENABLE_TEST_ROUTES=true`. Nothing to
  start by hand; dev DB untouched. CI: `.github/workflows/e2e.yml`.
- **Security**: `/api/debug/games` (leaked all live games in production) moved to
  `/api/test/games`; test routes are opt-in and impossible in production
  (`backend/src/runtimeFlags.ts`).
- **Structure**: fixtures (`e2e/support/test.ts` → `players`, `api`), page objects
  with actions/assertions, specs split by feature in `e2e/specs/`, shared journeys
  in `support/flows.ts`, scripted board + Elo helper, no sleeps, `@smoke` tag.
- **Parallel**: unique users per test, `fullyParallel`, 2 workers (stable under
  `--repeat-each`). Find Match spec is serial + Chromium-only (global queue).
- **App bugs the suite found and that were fixed**: wide layout stuck narrow
  after static-build hydration; game ids colliding when created in the same ms;
  concurrent token refreshes revoking the session.

**Read `e2e/README.md`** before writing tests — it documents the fixtures, the
scripted board, the test-only endpoints and the conventions (literal step titles,
no sleeps, arrange via `api`, act via UI, no magic numbers).

## Remaining work

None. Notes on what's done are below.

## Stack update (12–16): order and why

Reviewed 2026-12-21. Order: **12 → 13 → 14 → 15**, with **16** in parallel
(it touches only `mobile/`). All five are done.

1. **12** is done (see below).
2. **13 (Mongoose)** is done (see below).
3. **14 (Express 5)** is done (see below).
4. **15 (TS 6)** is done (see below).
5. **16 (Expo SDK 58)** is done (see below), except the owner's check on a
   device.

### Facts every step can rely on (checked in handoff 12, 2026-12-21)

- **The deploy build without devDependencies works.** `NODE_ENV=production
  npm run build` on a clean worktree passed. Yarn and npm really do skip
  devDependencies there (no jest, ts-jest, `@types/*` or eslint were
  installed), so `typescript` and `@types/node` (the build's `types:
  ["node"]`) must stay in the backend's `dependencies`. The production
  `tsc` runs without `@types/express` and still passes, only because
  `strict: false` allows implicit `any`. Don't count on it to catch type
  errors, and run this check again after moving any package between
  `dependencies` and `devDependencies`.
- **Node is pinned to 24** (`engines` `>=24 <25` in the root and backend,
  `.nvmrc`). Yarn 1 enforces `engines`, and the Playwright image ships
  **Node 26** since 1.66, so the e2e job runs `actions/setup-node` with 24
  (like `test.yml`). Keep that step when you bump Playwright.
- **`npm audit` in `backend/`**: the backend uses yarn, and npm audits a
  stale, gitignored `backend/package-lock.json` if one is lying around (one
  showed 24 findings that were already fixed). Delete it, or run `npm audit
  --omit=dev --package-lock=false` to audit the installed tree.

### Watch list (blocked, not handoffs yet)

Recheck the peer ranges every few months (`npm view <pkg> peerDependencies`):

- **TypeScript 7** (native compiler): no stable compiler API yet;
  typescript-eslint wants `typescript <6.1.0`, ts-jest `<7` (2026-12-21).
  Move when both accept 7. The common workaround (alias `typescript` to the
  6.x package for the tools, native `tsc` for builds) isn't worth it here.
- **ESLint 10**: wait for `eslint-config-expo` to support it; the root and
  `mobile/` should move together.
- **`geoip-country`** depends on `ip-address ^6.4.0` (high advisory) even in
  its newest release, and it's the only backend finding left after 13. Low real risk (it parses IPs from our own request
  handling); replace the library if it ever matters.
- **Node 26** is LTS since Oct 2026; Node 24 is supported until Apr 2028. No
  hurry.

Handoff 17 (socket handlers trusted client-supplied ids) is done and was
removed: the handshake refuses connections without a valid token, every
handler takes the actor from `socket.data.userId` (`backend/src/socketActor.ts`)
and rejects a payload id naming anyone else, game events check that the actor
plays the game, invites check sender/recipient, `cancel-pre-game` is refused
once both players are ready (it used to delete a running game with no rating
change), and `debug-fill-grid` is gone. The app retries a refused handshake
(`SocketProvider`). Tests: `WebSocketManager/security.test.ts`. The guest
identity gap it left (any client can get a token for any guest id) was closed
by handoff 18.
Handoff 19 (running games survive a deploy) is done and was removed
(2026-12-26): games are saved to MongoDB on every change (`GameStore`, a
write-through cache like guests), loaded lazily (handshake, REST, handlers),
turn clocks rebuilt from `turnEndsAt` with missed turns applied, deleted on end
plus a TTL index, and SIGTERM saves and releases every game before closing the
sockets so clients reconnect to the new instance. Part A's interim ending
("Server restarting", no rating change) was skipped: part B landed in the same
session, so shutdown saves from the start. Invites and the matchmaking queue
stay in memory on purpose (CLAUDE.md, "Deploys and restarts"); the app clears
them on reconnect. E2E: "Mid-game, a deploy leaves the game playable" (stack
backend releases the game through `/api/test/releaseGame`). Checked with a
real SIGTERM restart too. Migration: `backend/migrations/dropOldGameDocuments.ts`
(run it once on Atlas; it only deletes old stub documents).
Handoff 18 (web tokens, guest identity, CSP) is done and was removed
(2026-12-25; owner chose cookie + CSP over DPoP): on web the refresh token is
only an httpOnly cookie (`SameSite=Strict`, path `/auth`; native sends
`X-Client: native` and keeps it in secure-store), with an `Origin` check on
`/auth/refresh` and `/auth/logout`. Guests are one-time players: the server
picks the id (`POST /auth/guest`), the session is a session cookie (native:
memory only), and the stats live in a `Guest` document in MongoDB with a TTL
index (a day after last seen, never while connected), deleted on logout and
sign-up; logout warns first. The socket handshake loads the guest record, so
`user-connected` stays synchronous (Artillery caught the race; see finding 6
in `load/README.md`). An enforcing CSP (`backend/src/securityHeaders.ts`) and
every e2e test fails on a violation (`e2e/support/csp.ts`). E2E
`deployFreshBackend()` (`e2e/support/deploy.ts`) starts a second backend on
the stack's database, for "survives a deploy" specs. The full browser matrix
was waived by the owner (Firefox/WebKit not installed locally).
Everything else is done. Handoff 1 (coverage gaps: failure paths, auth UI,
reconnect, draw, cancels, chat, keyboard, admin) is done and was removed; 5–8 are
the app bugs it found.
Done and removed: handoff 6 (other players' emails sent to clients; see
`backend/src/publicPayloads.ts`, `e2e/specs/privacy.spec.ts`) and handoff 5
(draws change ratings; see `backend/src/elo.ts`) and handoff 8 (guest logout;
replaced by one-time guests in handoff 18) and handoff 7 (old "Guest-…"
lingering after sign-up; now `dropEndedGuest`).
Handoff 11 (app unit tests) is done and was removed: Jest 30 + `jest-expo` 58
in `mobile/` (`npm test`, CI job `app-tests.yml`, coverage gate on the tested
files only, table on the run page via the backend's `coverage-summary.js`).
Covered: `src/api/client.ts` (single-flight refresh, checked to fail with the
sharing removed; apiFetch retry; web cookie and native secure-store paths;
login/register/registerGuest/startGuest/logout), board rules extracted from
`GameProvider` into `src/game/selection.ts` (the client check is now
orthogonal like the server; it accepted diagonals), `src/game/players.ts`.
The handoff predated 18: `startupSession`, guest storage and
`applyGuestDelta` no longer exist (the server owns guests), so only
`forgetLegacyGuest` got a test. Patterns: `mobile/README.md`, "Unit tests".
Original text: `git log -1 --format=%H -- docs/handoffs/11-app-unit-tests.md`
gives the commit that removed it; `git show <that>~1:docs/handoffs/11-app-unit-tests.md`.
Handoff 20 (game state as a reducer) is done and was removed (2026-12-26):
`GameProvider`'s ~20 `useState`s and the rules in its socket handlers moved
into a pure reducer, `mobile/src/game/game-state.ts`, tested with plain calls in
`src/game/__tests__/game-state.test.ts` (the `game-ended` gameId check was
checked to fail with the guard removed). The provider dispatches and keeps the
side effects: the countdown (`remainingTime` stays a `useState`, a readout, not
a rule), the highlight and word-error timeouts, emits, the restore fetch. The
countdown now stops from an effect on `phase`/`result` instead of inside the
handlers, and `restored` is ignored by the reducer once a game is on screen.
No component tests (owner). Original text: `git show b0acb2c:docs/handoffs/20-game-reducer.md`.
Handoff 12 (dependency patch pass) is done and was removed: patch/minor bumps
in all three packages (express 4.22, socket.io 4.8.4, TS 5.9 in the backend;
Expo 56.0.24; Playwright 1.66.1, baselines unchanged), Node 24 pinned. Render
has no `NODE_VERSION` env var and its build log shows `Using Node.js version
24.24.0 via .nvmrc` (2026-12-21).
Handoff 13 (Mongoose 7 → 8 → 9) is done and was removed: `mongoose
^9.13.6` (driver 7.9.1, which fixes the `mongodb` SRV advisory), two
commits (`61278bd` for 8, `340bace` for 9). Code changes: no-op connect options
removed, the User `pre("save")` hook no longer takes `next` (9 doesn't pass
it), `makeAdmin` uses `returnDocument: "after"`. `seedUsers.ts` had been
broken since `userName` became required; fixed (`49fdb7c`). Mongoose 9 needs
MongoDB server 6.0+ and Node 20.19+; the local mongod (7.0) and
`mongodb-memory-server` (8.3) are fine. The owner confirmed Atlas (Cluster0,
free tier) runs MongoDB 8.0.40 (2026-12-21). After `yarn add` in
`backend/`, run `npx yarn@1.22.22 install --force --frozen-lockfile`:
otherwise yarn can replace `wordnet-db` without re-running `wordpos`'s
postinstall, and the backend crashes at start-up on a missing
`fast-index.noun.json` (clean installs, as on Render and CI, are fine).
Handoff 14 (Express 4 → 5) is done and was removed: `express ^5.3.0`,
`@types/express ^5.0.6`, `passport ^0.7.0` (its only change is about
`assignProperty`, unused here). SPA catch-all is `"/{*splat}"` (also matches
`/`). Every `req.body` destructure is guarded with `?? {}` (Express 5 leaves it
undefined without a JSON body). New `backend/src/errorHandler.ts`, mounted
last: JSON for every error (malformed JSON → 400, thrown/rejected → 500), logs
without message or body. `src/__tests__/requestBodies.test.ts` runs the auth
router on a real Express app to prove both. `@types/express` 5 types route
params as `string | string[]`: type them with `Request<{ id: string }>`.
Handoff 15 (backend TypeScript 6) is done and was removed: `typescript
~6.0.3` in the backend (same as root and `mobile/`, so the editor and `tsc`
agree). ts-node replaced by `tsx` (devDependency; `npm run dev`, one-off
scripts as `npx tsx <file>`). TS 6 defaults pinned in `backend/tsconfig.json`:
`types: ["node"]`, `strict: false` (target, module, rootDir, esModuleInterop
were already explicit); emitted JS is byte-identical to the TS 5.9 build.
`@types/node` moved to `dependencies` (the deploy build installs no
devDependencies, and it was only there nested under engine.io). ts-jest now
uses `src/__tests__/tsconfig.json` for the jest globals. The `(req.user as
any)` casts stay (separate cleanup).
Handoff 16 (Expo SDK 56 → 57 → 58) is done and was removed: one commit per
SDK. SDK 58 is expo 58.1, React 19.3, RN 0.88.2 (not 0.89 as planned),
gesture-handler 3.3, reanimated 4.7, worklets 0.13; react-native-web stays
0.21 (Expo pins `^0.21.4`), and visual baselines didn't change on either
step. Code changes: the board's drag uses `usePanGesture` (`Gesture.Pan()` is
deprecated in gesture-handler 3), ScrollView refs are typed
`ScrollViewInstance` and `useColorScheme` returns `"light" | "dark" | null`
(RN 0.88's strict TypeScript API). SDK 58 changes expo-router's default web
output to `server`; `app.json` already sets `"static"`, keep it. The
`mobile/package-lock.json` was regenerated: npm could not move `expo-router`
57 → 58 in place (a peer conflict on `expo-symbols`). `npm audit --omit=dev`:
3 moderate (`minimatch` under `@expo/fingerprint`), was 10. **Not checked on
a device yet** (no native tests): before a store build, try a game in Expo Go
(SDK 58 only): board drag, the submitted-words animation, login with
secure-store.
Handoff 10 (coverage without Codecov) is done and was removed: the Codecov
upload (it never worked, no token) is gone. `backend/jest.config.js` counts
every file in `src/` and `models/` (`collectCoverageFrom`) and has a
`coverageThreshold` gate (55 / 52 / 54 / 56), enforced on CI's unit step; the
contract step runs without coverage. CI writes a coverage table to the run's
summary page and uploads the HTML report (`backend-coverage`, 14 days). See
`backend/src/__tests__/README.md`.
Handoff 9 (backend build config) is done and was removed: the backend uses
`node16` module resolution (`32c404d`). Its Part B (TS 6) became handoff 15.
Handoff 3 (flakes at 4 workers) was closed by the owner: two causes fixed
(`addce8a`, `c4577b8`), a rare WebKit one left open, `workers` stays at 2. Notes
in git history (`git show cb15edc:docs/handoffs/03-parallel-stress-flakes.md`).
Handoff 4 (housekeeping) is done and was removed: backend logging without
user data, lockfiles (one package manager per package; the deploy `build`
installs from them with `npm ci` / `yarn --frozen-lockfile`), the e2e stack on
the compiled backend, ESLint for the e2e suite and the app (`npm run lint` in
`mobile/`), and the legacy Next.js `frontend/` deleted.
Handoff 2 (phone viewport, visual snapshots, accessibility) is done and was
removed: phone projects, `specs/phone.spec.ts`, `specs/visual.spec.ts` with
Docker-rendered baselines, `specs/a11y.spec.ts`; see `e2e/README.md`.

## Ground rules for every session

- Run `npm run test:e2e` (all browsers) before committing; it must be green.
  For new tests also run `npx playwright test <file> --repeat-each=5` to prove
  they're not flaky.
- After changing specs run `npm run test:e2e:desc` and commit
  `e2e/parsed_e2e_description.md` (CI fails otherwise).
- A test that fails because the **app** is wrong is a finding, not a test to
  bend: fix the app (with a unit test where possible) in its own commit, or
  write it up for the owner. Several real bugs were found this way already.
- Don't start Expo with `CI=1` (disables file watching). The e2e stack serves a
  build — restart it (or the test run) after app/backend changes.
- Commit in logical units; never push without the owner's go-ahead.
