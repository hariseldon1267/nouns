# Handoff 12: dependency patch pass and Node pin

Read `README.md` in this folder first. This is the first step of the stack
update plan (the order and the reasons are in the README's "Stack update"
section). It isn't e2e work. Do it before 13–16: it clears most of the
`npm audit` findings with little risk and gives the later majors a clean base.

## Starting point (measured 2026-12-21)

Three packages, three lockfiles. Install with the right tool, or the lockfile
CI uses won't change:

| Package | Lockfile | Install with |
|---|---|---|
| root (Playwright, e2e lint) | `yarn.lock` | `yarn` |
| `backend/` | `backend/yarn.lock` | `npx yarn@1.22.22` (CI and Render use `--frozen-lockfile`) |
| `mobile/` | `mobile/package-lock.json` | `npm` / `npx expo install` |

`npm audit --omit=dev` in `backend/` (run it again first, it changes daily):

- **high**: `body-parser` (3 DoS advisories) and `cookie` <0.7, both via
  `express@4.18.2`. Fixed by express 4.22.x.
- **high**: `ip` (SSRF), via `mongoose@7.6` → `mongodb@5.9` → `socks`. Not
  fixed here: handoff 13 removes it.
- **high**: `ip-address` 6.4, via `geoip-country`. Even the newest
  geoip-country still depends on `ip-address ^6.4.0`, so a bump doesn't fix
  it. Leave it, and note it in the README's watch list (step 4).
- `diff` 4.0.2, via `ts-node`. Handoff 15 removes ts-node.

`mobile/`: high findings in `@xmldom/xmldom`, via `@expo/config-plugins`
(build-time only, never in the app bundle). An SDK 56 patch release may bump
it. If it doesn't, handoff 16 will.

## What to do

### 1. Backend: bump within the current ranges

In `backend/`, run `npx yarn@1.22.22 upgrade` (stays within `^` ranges).
Expected: express 4.22.x, socket.io 4.8.x, mongoose 7.8.x, jsonwebtoken
9.0.3, cors 2.8.6, jest 30.5, **ts-jest 29.4.15** (its peer range allows
TS 6, which handoff 15 needs), dotenv 17.4, geoip-country, ts-node 10.9.2.
`typescript` will float to 5.9 because the range is `^5.1.6`. That's fine
and a useful step toward 6. If 5.9 brings new type errors, fix them here
(they're usually small) rather than pinning 5.2.

Don't take majors here (express 5, mongoose 8/9, dotenv 18, @types/express 5,
@types/node 26): they have their own handoffs or don't matter.

Check: `npm audit --omit=dev` shows only `ip` and `ip-address` (and `diff`
until 15). Run `npm test` and `npm run build`.

### 2. App: Expo SDK 56 patch releases

In `mobile/`, run `npx expo install --fix`. It moves every `expo-*` package,
`expo-router` and `@expo/ui` to the newest 56.x patch the SDK allows. Also bump
`socket.io-client` to 4.8.4 to match the server. Don't move to SDK 57/58 here
(that's handoff 16).

Check: `npm run lint` clean, `npx expo-doctor` clean (or only known
warnings, written down).

### 3. Root: Playwright and lint tooling

- `@playwright/test` 1.58.0 → 1.66.x (it's pinned exactly; keep it pinned).
  **Three places must agree**: `package.json`, the CI container tag in
  `.github/workflows/e2e.yml` (`mcr.microsoft.com/playwright:v1.xx.x-noble`),
  and `e2e/visual-docker.sh` (reads the installed version, nothing to edit).
  New browser builds change rendering: **re-render the visual baselines**
  with `npm run test:e2e:visual:update` (Docker) and look at the diffs
  before committing them.
- `@axe-core/playwright`, `eslint-plugin-playwright`, `typescript-eslint`
  (8.76), `mongodb-memory-server` (12.1), `prettier` (3.10) within ranges.
- Leave `eslint` on 9 and `typescript` on 6.0 (see the README's watch list).

Check: `npm run lint:e2e`, then e2e as CLAUDE.md says (Chromium projects
only, never more than 2 workers, check nobody else is running one):
`npx playwright test --project=chromium --project=mobile-chrome`.

### 4. Pin Node 24 everywhere

Node 24 is LTS until April 2028, and CI already uses it. Nothing pins it for
the Render deploy, so Render picks its own default.

- Add `"engines": { "node": ">=24 <25" }` to the root `package.json` and
  `backend/package.json`. Render reads `engines.node` from the root.
- Ask the owner what Node version the Render dashboard shows for the
  service, and whether a `NODE_VERSION` env var is set there (it overrides
  `engines`). Don't guess.
- A `.nvmrc` with `24` at the root is cheap and helps local setups.

### 5. A gotcha to keep in mind for every handoff after this one

The Render build is the root `build` script. Render sets
`NODE_ENV=production`, and **yarn and npm skip devDependencies at install
time when NODE_ENV is production**. That's probably why `typescript` and
`ts-node` are in the backend's `dependencies`. Before moving anything
between `dependencies` and `devDependencies`, simulate the deploy:
`NODE_ENV=production npm run build` from the root, on a clean checkout
(`git clean -xdf backend/node_modules mobile/node_modules` first). Check
this once here, and write the result in this folder's README so 13–16 can
rely on it.

## Docs to update

- `CLAUDE.md`: nothing, unless a command changed.
- README in this folder: the result of step 5; the geoip-country note on the
  watch list; remove the row for 12; add a "Done and removed" note. Then
  delete this file.

## Done when

- `npm audit --omit=dev`: backend shows only `ip`, `ip-address`, `diff`.
- Backend: `npm test` and `npm run build` green. App: `npm run lint` green.
  Root: `npm run lint:e2e` and the Chromium e2e run green, visual baselines
  re-rendered in Docker.
- Node pinned (`engines`) and the owner has confirmed what Render uses.
- One commit per package (backend, app, root/e2e, Node pin), each with its
  lockfile. Push straight to `main`, but only when the owner asks.
