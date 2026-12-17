# Handoff 4 — Housekeeping found along the way

Small, independent items. Read `README.md` in this folder first.

## Done (Dec 2026, commits `cfc6bca` … `84689a6`)

- **Backend logs**: whole game/user objects (emails included) are no longer
  logged; ids and counts only, via `backend/src/logger.ts` with
  `LOG_LEVEL=debug|info|warn|error|silent` (default: info in production, debug
  elsewhere).
- **Backend CI on Node 24** (`.github/workflows/test.yml`), same as e2e.
- **Lockfiles**: one package manager per package. Root and `backend/` use yarn
  (Yarn 1 `yarn.lock`); `mobile/` uses npm and its `package-lock.json` is now
  tracked (gitignore exception). The duplicate root `package-lock.json` was
  untracked. E2E CI installs mobile with `npm ci`. Locally, plain `yarn` resolves
  to Yarn 4 through corepack and rejects the v1 lockfile: use
  `npx yarn@1.22.22 …` to change root/backend deps.
- **E2E stack runs the compiled backend** (`tsc` → `node dist/src/server.js`).
- **`POST /api/test/deleteUser` removed** (no callers).
- **ESLint for tests**: `npm run lint:e2e` (tsc + `eslint-plugin-playwright`),
  run in e2e CI.

## Remaining

- **Production build ignores the lockfiles.** The root `build` script (what
  Render runs) does `rm -rf node_modules package-lock.json && npm install` in
  `mobile/` and `backend/`, so deploys still resolve dependencies fresh. Switch
  to `npm ci` in `mobile/` and `yarn install --frozen-lockfile` in `backend/`.
  This changes the deploy, so the owner should sign off and watch the next one.
- **The mobile app isn't linted.** `npm run lint` in `mobile/` (`expo lint`)
  finds nothing to check: `mobile/` has no ESLint config, so ESLint picks up the
  root `eslint.config.mjs`, which matches only `e2e/` files, and reports every
  app file as ignored. Fix: add `mobile/eslint.config.js` (what
  `npx expo lint` scaffolds: `eslint-config-expo` flat config), fix whatever it
  flags in its own commit, then run it in CI next to `lint:e2e`. Until then
  `npx tsc --noEmit` in `mobile/` is the only static check.
- **Legacy Next.js `frontend/`** is still in the repo and built by
  `build:legacy-frontend`. Owner's call whether to delete it now that the Expo
  web app is the only frontend. It still has both `yarn.lock` and
  `package-lock.json` tracked.
