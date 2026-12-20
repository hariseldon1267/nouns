# Handoff 10 — Backend coverage in CI, without Codecov

Read `README.md` in this folder first. This isn't e2e work: it's backend CI
config, found while splitting the contract tests into their own CI step
(`4971fde`, `4db85e9`).

## The problem

`.github/workflows/test.yml` (Backend Tests) ends with
`codecov/codecov-action@v4`, which uploads the coverage reports to codecov.io.
**It has never worked.** The repo has no secrets (`gh secret list` is empty),
and Codecov rejects every upload with
`Token required - not valid tokenless upload`. The step still shows green
because of `fail_ci_if_error: false`. It was added on 2026-01-11
(`0c09d95`, "backend tests - add to pipe").

The owner decided (2026-12-20) **not to use an external coverage service**.
Coverage should live in CI and in the local workflow.

## Current state (after `4db85e9`)

- `backend/package.json` scripts:
  - `test`: `jest`, the whole suite (183 tests)
  - `test:unit`: everything except `src/__tests__/contracts/` (170)
  - `test:contracts`: only the contract tests (13)
  - `test:coverage`: `jest --coverage`
- CI steps:
  - `yarn test:contracts --coverage --coverageDirectory coverage/contracts`
  - `yarn test:unit --coverage --coverageDirectory coverage/unit`
  - the Codecov upload of both `lcov.info` files

  **Each test runs exactly once. Keep it that way** (the owner explicitly
  didn't want the suite run twice).
- `backend/jest.config.js` has no coverage settings: no `collectCoverageFrom`,
  no `coverageThreshold`, default reporters. `coverage/` is gitignored.

Coverage measured on 2026-12-20 (statements / branches / functions / lines):

| Run | Stmts | Branch | Funcs | Lines |
|---|---|---|---|---|
| unit (`test:unit`) | 72.27 | 63.95 | 64.53 | 73.43 |
| contracts only | 47.85 | 38.34 | 42.36 | 49.93 |
| whole suite | 72.78 | 63.95 | 64.53 | 73.96 |

**Caveat:** without `collectCoverageFrom`, Jest only counts files that some
test imports, so files no test touches are missing and the numbers above are
inflated. See step 2.

## What to do

### 1. Remove the Codecov upload step

Delete the `Upload coverage reports` step from `test.yml`. Keep
`--coverageDirectory` on both steps only if a later step uses those
directories (steps 3 and 4 do).

### 2. Coverage thresholds (the quality gate; this is the important part)

In `backend/jest.config.js`:

- Add `collectCoverageFrom` so that untested files count as 0%. A likely
  starting point: `["src/**/*.{ts,js}", "!src/__tests__/**", "!src/testServer.*"]`.
  Look at what's under `src/`, `models/`, `middleware/` etc. and decide what
  counts as app code. Leave out scripts (`dbscript.ts`, `seedUsers.ts`,
  `migrations/`) and dead files. Handoff 9 names `src/testServer.js` and
  `models/Player.js` as dead; if 9 has already deleted them, nothing to do.
  Expect the percentages to drop when you add this. Re-measure them.
- Add `coverageThreshold.global` a little below the re-measured **unit-run**
  numbers: round down to a whole percent, then 1–2 more points of slack.
  Coverage then can't fall without CI failing, and normal refactors don't trip
  it.
- **The catch:** Jest applies the threshold to every `--coverage` run. The
  contract-only run (~48%) would fail any threshold set for the unit run.
  Options:
  - Pass `--coverageThreshold '{}'` on the contracts step, so the gate is
    enforced on the unit run only. This is the simplest option. The contract
    tests exist to check payload shapes, not to add coverage, and the unit run
    is ~the whole suite's coverage anyway (see the table).
  - Or drop `--coverage` from the contracts step entirely. Also fine. Then
    the contracts step needs no `--coverageDirectory` either.

  Either way, `yarn test:coverage` (the whole suite) must still pass the
  threshold locally.

### 3. Coverage summary on the run page

After the unit step, write a short coverage table to `$GITHUB_STEP_SUMMARY`,
so the numbers show on the run's summary page.

- Easiest: add `json-summary` to the reporters for the CI run, e.g.
  `--coverageReporters=text --coverageReporters=lcov --coverageReporters=json-summary`.
  Then turn `coverage/unit/coverage-summary.json` (its `total` key) into a
  Markdown table with a small `node -e` or a script in `backend/scripts/`. Use
  `if: always()`, so the table also shows when the threshold fails.
- Don't add a third-party action for this; plain shell or node is enough.
- Keep the `text` reporter, so the per-file table stays in the logs.

### 4. HTML report as a run artifact (optional, the owner said "maybe")

`actions/upload-artifact@v4` with `path: backend/coverage/unit/lcov-report`,
`if: always()`, and a short `retention-days` (e.g. 14). Do it if it's cheap.

## Docs to update

- `backend/src/__tests__/README.md`: thresholds, where the HTML report is
  (`coverage/lcov-report/index.html` locally, and the CI artifact if step 4
  is done), and what to do when the gate fails (add tests; don't lower the
  numbers unless code was deleted).
- `CLAUDE.md`, the "Backend unit tests" bullet under Development Commands:
  mention the coverage gate.
- This folder's `README.md`: remove the row for 10 from "Remaining work" and
  add a "Done and removed" note. Then delete this file.

## Done when

- No Codecov step in `test.yml`.
- `yarn test:coverage` passes locally and fails when the threshold is raised
  above the actual numbers (check this once, then revert).
- The Backend Tests run on `main` is green. Its summary page shows the coverage
  table. Each test still runs once (13 contract tests + 170 unit tests, no
  third test step).
- Owner conventions: push straight to `main`, but only when the owner asks.
  The backend uses `npx yarn@1.22.22` (CI uses `--frozen-lockfile`), so
  commit `yarn.lock` if dependencies change. No new dependencies should be
  needed.
