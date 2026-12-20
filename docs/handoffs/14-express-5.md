# Handoff 14: Express 4 → 5

Read `README.md` in this folder first. Do handoff 12 first: it already moves
Express to 4.22.x, which fixes the audit findings. This handoff is the major
upgrade itself. Independent of 13. Do it after 13 so that only one big backend
change is in flight at a time.

Guide: [expressjs.com/en/guide/migrating-5](https://expressjs.com/en/guide/migrating-5.html).
Also bump `@types/express` to 5 and `passport` to 0.7 in the same change.

## What the code uses (2026-12-21)

Routes live in `backend/src/server.ts`, `src/routes/auth.ts`,
`src/routes/admin.ts`, and the test router mounted at `/api/test`.
Middleware: `express.json()`, `cookie-parser`, `cors`, `passport.initialize()`,
`express.static`.

Known breaking spots:

1. **SPA catch-all**, `src/server.ts:583`: `app.get("*", ...)`. Express 5's
   router (path-to-regexp 8) rejects a bare `*`. Use a named wildcard
   (`"/{*splat}"`, see the guide) and check that `/` itself still falls back
   to `index.html` (a named wildcard may not match the root path; the guide
   explains both forms). Deep links and hard refreshes depend on it: e2e
   reloads pages, so it covers this.
2. **`req.body` is `undefined`** in Express 5 when no body parser ran (4 gave
   `{}`). Destructuring it throws. Unguarded destructures today:
   `src/routes/admin.ts:78`, `src/server.ts:384`, `:478`, `:532`, `:560`,
   `src/routes/auth.ts:74`, `:113`. (`auth.ts:227/241/250/260` already use
   `req.body?.` / `|| {}`.) A POST without `Content-Type: application/json`
   now crashes those handlers with a 500 instead of a validation error. Guard
   them, and add a unit or contract test that posts with no body to one of the
   auth routes and expects a 400, not a 500.
3. **`req.query`** is a read-only getter, and the default query parser is now
   `"simple"` (no nested objects). `admin.ts:50-52` only reads flat params,
   so it should be fine. Grep for any code that writes to `req.query`.
4. **Rejected promises from async handlers now go to the error handler.**
   Express 4 left them unhandled. Most handlers have their own try/catch.
   Check that there's a final error-handling middleware that returns JSON
   and logs **without user data** (handoff 4 made logging free of user data:
   keep it so). An uncaught error must not return the default HTML stack
   page in production.
5. `res.status()` only takes integers 100–999; `res.redirect('back')` and
   `res.send(status)` are gone. A grep found none of these, but check again
   after the bump with `tsc`. The v5 types flag most removed APIs.
6. **passport 0.7**: the app uses only `LocalStrategy` on `/login` with
   `{ session: false }` (`src/passportConfig.js`, `src/routes/auth.ts:208`).
   0.7's breaking changes are about sessions (`req.logIn` regenerating the
   session), so they shouldn't apply. Confirm with the passport changelog.
   *Optional, owner's call:* passport is now only a wrapper around one
   `bcrypt.compare`. Replacing it with a small handler would remove three
   dependencies. Ask before doing it, and don't mix it into the upgrade commit.
7. **ts-node gotcha** (CLAUDE.md): `req.user` is cast `(req.user as any)`
   because ts-node ignores global augmentation. With `@types/express@5` the
   casts must keep working. Don't add a global `Express.User` augmentation.

Socket.io attaches to the `httpServer`, not to the Express router, so this
change doesn't affect it.

## Steps

1. In `backend/`: `npx yarn@1.22.22 add express@^5 passport@^0.7` and
   `npx yarn@1.22.22 add -D @types/express@^5`.
2. `npm run build`. Fix the type errors, then go through the list above.
3. `npm test` (unit and contract tests), then Chromium e2e (CLAUDE.md resource
   rules). Then a manual check: run the compiled backend with `SERVE_WEB=true`
   and open `/`, `/game`, an unknown path, and a hard refresh on each.
4. Re-run the `NODE_ENV=production` build check from handoff 12.

## Docs to update

- `CLAUDE.md`: Architecture says "Express.js". Add the major version only if
  useful.
- This folder's README: remove the row for 14 and add a "Done and removed"
  note, then delete this file.

## Done when

- `express@5`, `@types/express@5`, `passport@0.7` in `package.json` and
  `yarn.lock`.
- The SPA fallback works for `/` and deep links. A POST with no body to a
  guarded route gets a 4xx, with a test that proves it.
- Backend build, unit tests, contract tests, and Chromium e2e all green.
- Push straight to `main`, but only when the owner asks.
