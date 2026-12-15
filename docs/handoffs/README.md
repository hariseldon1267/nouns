# Handoffs

Work handed to follow-up sessions: e2e improvements (2–4) and app bugs the e2e
suite found (5–8).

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

| # | File | What | Size |
|---|------|------|------|
| 2 | [02-phone-visual-a11y.md](02-phone-visual-a11y.md) | Phone-viewport project, visual snapshots, axe accessibility checks | M |
| 3 | [03-parallel-stress-flakes.md](03-parallel-stress-flakes.md) | Flakes under parallel load (a click that does nothing) — investigate app-side causes | M, investigative |
| 4 | [04-housekeeping.md](04-housekeeping.md) | Smaller cleanups: mostly done; deploy lockfiles + legacy frontend left (owner calls) | S |
| 5 | [05-draw-rating.md](05-draw-rating.md) | App fix: draws change ratings (Elo), preview and result agree | S–M |
| 7 | [07-guest-ghost-after-signup.md](07-guest-ghost-after-signup.md) | App fix: old "Guest-…" stays in online lists for 10 s after sign-up | S |
| 8 | [08-guest-logout.md](08-guest-logout.md) | App fix: guest logout + reload logs straight back in | S |

Handoff 1 (coverage gaps: failure paths, auth UI, reconnect, draw, cancels,
chat, keyboard, admin) is done and was removed; 5–8 are the app bugs it found.
Handoff 6 (other players' emails sent to clients) is done and was removed: see
`backend/src/publicPayloads.ts` and `e2e/specs/privacy.spec.ts`.
Suggested order: 5, 8, 7, then 2, 3, 4. They are independent.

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
