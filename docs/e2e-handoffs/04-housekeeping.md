# Handoff 4 — Housekeeping found along the way

Small, independent items. Read `README.md` in this folder first.

- **Backend logs leak and slow down**: `GET /api/getCurrentGameState` logs
  `JSON.stringify(games, null, 2)` (every live game, including emails) on each
  request, and `createPreGame`/`handlePlayerReady` log whole game objects
  (`backend/src/server.ts` ~line 418, `WebSocketManager.ts` ~lines 413–414, 495).
  Remove or reduce to ids; consider a log level env var.
- **Backend CI uses Node 18** (`.github/workflows/test.yml`), which is end-of-life;
  the e2e workflow uses 24. Align (and check `yarn test` still passes).
- **`mobile/` has no tracked lockfile** (`**/package-lock.json` is gitignored at
  the root, but the root `package-lock.json` *is* tracked). CI does
  `npm install` in `mobile/` unpinned — builds aren't reproducible. Decide on one
  package manager per package and commit its lockfile; switch CI to `npm ci` /
  `yarn --frozen-lockfile`.
- **E2E stack runs the backend via `ts-node --transpile-only`.** Production runs
  the compiled `dist/`. Consider `npm run build` + `node dist/src/server.js` in
  `start-stack.mts` for full production parity (watch `WEB_ROOT`, already
  env-driven).
- **Unused test endpoint**: `POST /api/test/deleteUser` has no caller since tests
  use unique users. Keep only if handoff 1 needs it; otherwise remove.
- **ESLint for tests**: add `eslint-plugin-playwright` (flags missing `await`,
  `waitForTimeout`, conditional expects) and run it in CI.
- **Legacy Next.js `frontend/`** is still in the repo and built by
  `build:legacy-frontend`. Owner's call whether to delete it now that the Expo
  web app is the only frontend.
