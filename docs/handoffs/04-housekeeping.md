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
- **ESLint for the app**: `npm run lint` in `mobile/` (tsc + `eslint-config-expo`
  56, the config `expo lint` scaffolds, incl. the React Compiler rules; zero
  warnings allowed), run in e2e CI. Refs that callbacks read go through
  `useLatest` (updated in a layout effect, not during render), hydration flags
  through `useHydrated` (`useSyncExternalStore`).

## Remaining

- **Production build ignores the lockfiles.** The root `build` script (what
  Render runs) does `rm -rf node_modules package-lock.json && npm install` in
  `mobile/` and `backend/`, so deploys still resolve dependencies fresh. Switch
  to `npm ci` in `mobile/` and `yarn install --frozen-lockfile` in `backend/`.
  This changes the deploy, so the owner should sign off and watch the next one.
- **Legacy Next.js `frontend/`** is still in the repo and built by
  `build:legacy-frontend`. Owner's call whether to delete it now that the Expo
  web app is the only frontend. It still has both `yarn.lock` and
  `package-lock.json` tracked.
