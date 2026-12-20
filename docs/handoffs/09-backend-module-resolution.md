# Handoff 9 — Backend `moduleResolution` and TypeScript version

Read `README.md` in this folder first. Not e2e work: a backend build config fix
found while adding the contract tests (`a66431c`, `a36a6ec`).

## The problem

`backend/tsconfig.json` uses `"module": "commonjs"` with
`"moduleResolution": "node"` (= `node10`). Two TypeScript versions live in the
repo:

| Where | TypeScript | Used by |
|---|---|---|
| `backend/node_modules` | 5.2.2 (`^5.1.6`) | `npm run build`, `npm run dev` (ts-node), ts-jest, CI |
| root + `mobile/` | 6.0.3 (`~6.0.3`) | e2e lint, app lint, **the owner's editor** |

TS 6 deprecates `node10`, so the editor shows an error on
`backend/tsconfig.json` (TS5107). Today it's only noise, because the backend
compiles with TS 5, but `node10` stops working in TS 7. The message suggests
`"ignoreDeprecations": "6.0"`, and TS 5.2 **rejects** that value, so it can't
just be silenced.

Also in TS 6: `types` defaults to `[]` (no automatic `@types/*` loading). That
is what made the editor report missing `jest` globals in backend tests. It's
worked around by `backend/src/__tests__/tsconfig.json` (explicit `types`, and
`node16` resolution for the same reason as above). The backend's source files
type-check under TS 6 today because they import what they need.

## Part A: switch the backend to `node16` (small, do this)

Set in `backend/tsconfig.json`:

```jsonc
"module": "node16",
"moduleResolution": "node16",
```

`backend/package.json` has no `"type": "module"`, so every file stays CommonJS
and the emitted JS is the same. Checked on 2026-12-20 (not committed):

- `tsc --noEmit` with node16: **0 errors on TS 5.2 and on TS 6.0.3**.
- Output diff, `tsc --outDir` both ways: 26 JS files, the only differences are
  `"use strict"` + an `__esModule` marker added to the three plain `.js` files
  (`allowJs`):
  - `models/Player.js`: empty, nothing imports it. Delete it.
  - `src/testServer.js`: a leftover "Hello World" Express app on :4000, nothing
    references it. Delete it.
  - `src/passportConfig.js`: loaded for its side effect
    (`require("./passportConfig")` in `server.ts`); nothing in it depends on
    sloppy mode, so `"use strict"` is harmless. The login e2e tests cover it.
- After that, remove the `module`/`moduleResolution` override (and its comment)
  from `backend/src/__tests__/tsconfig.json`; keep its explicit `types`.

What node16 resolution changes in principle: package `exports` maps are
respected, so a deep import into a package's internals that isn't exported
would stop resolving. None today (the compile above is clean); just know why
if one appears later.

Verify:

1. `cd backend && npx tsc --noEmit -p . && ../node_modules/.bin/tsc --noEmit -p .`
   (TS 5 and TS 6), plus the same with `-p src/__tests__`.
2. `cd backend && npm test`.
3. `npm run dev` boots (ts-node reads the same tsconfig), then log in once.
4. `npm run test:e2e` (the stack compiles the backend with `tsc`, as the deploy
   does).
5. The editor shows no error on `backend/tsconfig.json`.

## Part B: one TypeScript version for the backend (bigger, owner's call)

Moving the backend to TS 6 would end the "passes in CI, red in the editor"
split for good, but it's blocked by tooling:

- **ts-jest 29.4** declares `typescript: ">=4.3 <6"`. Check
  `npm view ts-jest peerDependencies` for a release that supports TS 6 before
  anything else; without one, the unit tests can't move.
- **ts-node 10.9** (`npm run dev`) is unmaintained and untested on TS 6.
  Alternatives: `tsx`, or Node 24's built-in type stripping (no enums,
  namespaces or parameter properties; check the code first). Mind the existing
  gotcha: ts-node ignores `declare global` augmentation, hence the
  `(req.user as any)` casts (CLAUDE.md); whatever replaces it must not need
  those casts to change.
- TS 6 defaults to change explicitly in `backend/tsconfig.json`: `types`
  (list `node`, `jest` where needed, `passport`), and keep `strict: false`
  (TS 6 defaults to strict) unless strict mode is its own project.

Upgrade with `npx yarn@1.22.22 add -D typescript@~6.0.3` in `backend/` (CI
installs with `--frozen-lockfile`), so `yarn.lock` changes with it.

## Done when

- Part A committed; no TS errors in the editor on `backend/tsconfig.json` or any
  backend file; all checks above green.
- Part B either done, or written up here for the owner with what blocks it.
