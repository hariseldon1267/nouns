# Handoff 15: backend TypeScript 6, ts-node replaced

Read `README.md` in this folder first. Do handoff 12 first (it brings in
ts-jest 29.4.15, which allows TS 6). Best after 13 and 14, so their type
changes land under the compiler you already know.

This is Part B of the old handoff 9. Its notes are in git history:
`git show 32c404d:docs/handoffs/09-backend-module-resolution.md`. The short
version follows.

## Why

`mobile/` and the root (e2e) are on TypeScript 6.0. The backend is on 5.x
(5.2, or 5.9 after handoff 12). The editor uses the root TS 6, so backend
files can show errors that the backend's `tsc` never reports (see the memory
note "Editor TS 6 vs backend TS 5"). One version ends that split.

**Not TS 7.** TS 7 (the native Go compiler) is out, but it has no stable
compiler API yet, and the latest typescript-eslint (`typescript <6.1.0`) and
ts-jest (`<7`) don't accept it (peer ranges checked 2026-12-21). It's on the
README's watch list.

## Steps

### 1. Replace ts-node

ts-node 10.9 is unmaintained, untested on TS 6, and drags in a `diff`
advisory. It's used by:

- `backend/package.json` → `"dev": "ts-node src/server.ts"`.
- One-off scripts run as `npx ts-node <file>`: `dbscript.ts`, `seedUsers.ts`,
  `createUsers.ts`, `makeAdmin.ts` (its usage text too), `migrations/*.ts`,
  `scripts/word-sync/pullFromProd.ts`.
- Docs: `CLAUDE.md` (Development Commands, the resource rules' process list,
  the "ts-node gotcha"), `README.md`, `LOCAL_SETUP.md`, `SEEDING.md`,
  `Dev notes.md`.
- `.claude/settings.local.json` allow-rules mention `npx ts-node`. Tell the
  owner; don't edit their local settings unasked.

Recommended: **`tsx`** as a devDependency (`tsx src/server.ts`, and
`tsx watch src/server.ts` would give the dev server the hot reload it never
had: offer it to the owner as a `dev:watch` script, don't replace `dev`).
Node 24's built-in type stripping is the alternative, but it doesn't
rewrite the extensionless relative imports the source uses, so tsx is the
smaller step.

Mind the `NODE_ENV=production` install (handoff 12, step 5): `ts-node` is in
`dependencies` today. Production runs `node dist/src/server.js` and never
needs ts-node or tsx, so `tsx` belongs in devDependencies. Remove `ts-node`
from `dependencies`. `typescript` must stay where the Render build can see
it (it runs `tsc`).

**The `req.user` casts.** CLAUDE.md says to cast `(req.user as any)._id`
because ts-node ignored global augmentation. tsx doesn't type-check at all,
so the reason goes away. Leave the casts as they are anyway: removing them is
separate cleanup. Update the gotcha's wording in CLAUDE.md and in the memory
note `ts-node-global-augmentation-ignored` to say that ts-node is gone.

### 2. TypeScript 6

`npx yarn@1.22.22 add typescript@~6.0.3` (match the `~6.0.x` used in
`mobile/` and the root). TS 6 changes defaults. Set these explicitly in
`backend/tsconfig.json`:

- `types`: defaults to `[]` in TS 6. List what the build needs (`node`; and
  anything that relied on global ambient types). `src/__tests__/tsconfig.json`
  needs `jest` as well.
- `strict`: TS 6 defaults to `true`. Keep `"strict": false` explicitly.
  Strict mode is its own project, not part of this one.
- `module`/`moduleResolution` are already `node16` (handoff 9 Part A).
  `node10` is deprecated in 6; nothing to do.
- Read the TS 6.0 release notes for other default changes (e.g. `target`,
  `esModuleInterop`) and pin whatever the build relied on.

Then: `npm run build`, `npm test`. ts-jest must use TS 6 without warnings
(it prints a version warning if out of range).

### 3. Check the editor split is gone

Open a few backend files in VS Code (root TS 6): no errors that `tsc` doesn't
also report. `mcp__ide__getDiagnostics` helps here.

## Docs to update

- `CLAUDE.md`: Development Commands (`npm run dev`, seeding commands),
  resource rules' process list (`ts-node src/server.ts` → tsx), the gotcha.
- `README.md`, `LOCAL_SETUP.md`, `SEEDING.md`, `Dev notes.md`: `npx ts-node`
  → `npx tsx`.
- Memory notes `editor-ts6-vs-backend-ts5` and
  `ts-node-global-augmentation-ignored`: update or delete (they'd be wrong).
- This folder's README: remove the row for 15 and add a "Done and removed"
  note, then delete this file.

## Done when

- `typescript@~6.0` in the backend. No `ts-node` in any `package.json`.
  `grep -rn ts-node` only finds history and the owner's local settings.
- `npm run dev`, `npm run build`, `npm test`, Chromium e2e green.
  `npx tsx dbscript.ts` works against a scratch DB.
- `NODE_ENV=production npm run build` from the root still works (deploy).
- Push straight to `main`, but only when the owner asks.
