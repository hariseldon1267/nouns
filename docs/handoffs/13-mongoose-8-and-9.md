# Handoff 13: Mongoose 7 → 8 → 9

Read `README.md` in this folder first. Do handoff 12 first (patch pass, Node
pin, the `NODE_ENV=production` build check).

## Why

The backend is on `mongoose@7` (7.6 before 12, 7.8.x after). 7.x is legacy
support on [mongoosejs.com/docs/version-support](https://mongoosejs.com/docs/version-support.html).
9 is current (released 2025-11-21). Its MongoDB driver 5.9 has a **critical**
advisory (GHSA-qmhq-mh7j-xr7c, SRV validation can redirect database traffic;
Atlas `mongodb+srv://` URIs are exactly that case), fixed only in driver
>= 7.8, i.e. **mongoose >= 9.11.5** (9.13.x ships driver ~7.9). Mongoose 8
doesn't fix it, so don't stop there. (The `ip` advisory this handoff used to
mention went away in 12's patch pass.) Mongoose says to upgrade
**through 8**: [7 → 8 guide](https://mongoosejs.com/docs/migrating_to_8.html),
then [8 → 9 guide](https://mongoosejs.com/docs/migrating_to_9.html). Two
commits, each green on its own.

## What the code uses (grep of `src/`, `models/`, scripts, 2026-12-21)

- Models: `backend/models/{Game,RefreshToken,User,Word}.ts`.
- Queries are plain: `find`/`findOne`/`findById` + `lean`, `countDocuments`,
  `save`, `updateOne`/`updateMany`, `deleteOne`/`deleteMany`, `insertMany`,
  `bulkWrite`, `aggregate`, one `findOneAndUpdate`, two `findByIdAndUpdate`.
  No callbacks, no `rawResult`, no `.remove()`, no `count()`.
- **Connect options**: `src/server.ts:57-61` and
  `migrations/migrateRatings.ts:13-14` pass `useNewUrlParser` /
  `useUnifiedTopology` with an `as ConnectOptions` cast. These have been
  no-ops since driver 4. Delete them (and the cast).
- **`{ new: true }`** in `makeAdmin.ts:15`. Still works in 8. Check the 9
  guide, and switch to `returnDocument: "after"` if 9 deprecates it.
- **`userSchema.pre("save", async function (next) { ... next() })`** in
  `models/User.ts:67`. An async hook that also calls `next()`. Check the 9
  guide's middleware section carefully: if 9 changed how `next` works in pre
  hooks, rewrite it as a plain async function without `next`. This hook hashes
  passwords, so a mistake breaks registration and login. The e2e auth specs
  cover it; the unit tests mock the models and won't catch it.
- The e2e stack (`e2e/stack/start-stack.mts:68-71`) loads **the backend's
  own** mongoose to seed the in-memory DB (`createConnection(uri).asPromise()`).
  It follows the upgrade automatically. Run e2e after each step.

## Things to check (not just compile)

- **Server versions.** Each driver major drops old MongoDB servers. Check the
  [compatibility table](https://mongoosejs.com/docs/compatibility.html)
  against:
  - Atlas (production): ask the owner for the cluster's MongoDB version, or
    have them check it in the Atlas UI. Don't connect to production yourself.
  - The local dev DB (`mongodb://localhost:27017/mygame`): `mongod --version`.
  - `mongodb-memory-server` (root `package.json`, used by e2e): see which
    mongod binary it downloads.
- **TypeScript.** 8 and 9 changed the inferred document and `lean()` types.
  `strict: false` hides most of it, but `npm run build` and the unit tests
  must stay clean. Don't fix type errors with `as any` where a real type is
  easy.
- **`_id` handling.** Guest ids are not ObjectIds (CLAUDE.md: "Fixed MongoDB
  ObjectId casting errors with guest IDs"). Both guides list cast/`_id`
  changes. Watch for any code path that queries by id with a guest id
  (`isValidObjectId` guards etc.) and make sure guests still work. The e2e
  guest specs exercise this.
- **Migrations and scripts** (`migrations/`, `scripts/word-sync/`,
  `dbscript.ts`, `seedUsers.ts`, `createUsers.ts`, `makeAdmin.ts`): no tests
  cover them. They must at least compile. Run `dbscript.ts` and `seedUsers.ts`
  against a scratch local DB (not the dev DB: use another DB name in
  `MONGODB_URI`) to prove they still work.

## Steps

1. `npx yarn@1.22.22 add mongoose@^8` in `backend/`. Work through the 7 → 8
   guide line by line against the list above. Remove the connect options.
   Build, unit tests, contract tests, Chromium e2e (CLAUDE.md resource rules).
   Commit.
2. `npx yarn@1.22.22 add mongoose@^9`. Same again with the 8 → 9 guide. The
   `pre("save")` hook is the likely change. Commit.
3. `npm audit --omit=dev`: the `mongodb` advisory should be gone, leaving only
   `ip-address` (geoip-country, see the README's watch list).

## Docs to update

- `CLAUDE.md` if anything about DB setup or scripts changed.
- This folder's README: remove the row for 13 and add a "Done and removed"
  note, then delete this file.

## Done when

- `mongoose@^9.11.5` or newer in `backend/package.json` and `yarn.lock`. No
  `useNewUrlParser`/`useUnifiedTopology` anywhere.
- Backend `npm test`, `npm run build`, Chromium e2e green after **each** of
  the two commits. Seeding scripts checked against a scratch DB.
- Atlas server version confirmed compatible by the owner **before** this is
  pushed. A driver/server mismatch only shows up in production.
- Push straight to `main`, but only when the owner asks.
