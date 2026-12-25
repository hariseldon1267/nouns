# Handoff 18: Web tokens in httpOnly cookies, server-issued guest identity, CSP

Read `README.md` in this folder first.

Decided with the owner 2026-12-25 (options compared in that session: localStorage
plus mitigations, memory only, httpOnly cookie, server sessions, DPoP-style
token binding, CSP). Chosen: **httpOnly cookie + CSP**. DPoP was rejected: it
adds server state (a replay cache), clock handling and native crypto modules,
and on the web it stops the same attack a cookie stops (token theft, not live
misuse by injected script). The owner also wants the two guest problems found
while planning fixed here (parts D and E).

**What a guest is (owner, 2026-12-25): a one-time player.** A guest lasts
until they log out or close the browser (on the phone: close the app), with no
time limit while they play. Whoever wants to keep their results signs up;
otherwise "Play as guest" next time is a new guest starting at 1000. The guest
record is still stored in MongoDB so that a **deploy doesn't end guests**
(owner, same day; the server keeps guests only in memory today). The database
row makes a guest survive the server restarting, not the browser closing.
Surviving deploys for running games is handoff 19. **Not started.**

## The problems

1. **The web app keeps the 30-day refresh token in `localStorage`.** The Expo
   app sends refresh tokens in the request body (native has no cookies), and
   the web build uses the same code (`mobile/src/lib/storage.ts` → localStorage
   on web, `mobile/src/api/client.ts`). Any script that runs on the page (XSS, a
   compromised dependency) can copy it and use the account for 30 days.
   CLAUDE.md's "never localStorage" only covers the 15-minute access token.
   The comment in `storage.ts` already says to revisit this.
2. **Anyone can become any guest.** `POST /auth/guest-token`
   (`backend/src/routes/auth.ts`) signs a 30-day token for any `guest-…` id the
   client sends. Guest ids are public (lobby, game payloads), and the app makes
   them up itself (`guest-${randomUUID()}` in `mobile/src/lib/guestStorage.ts`).
   After handoff 17 the token is the only identity the sockets trust, so this is
   now the remaining way to impersonate a player (guests only).
3. **No Content-Security-Policy.** Nothing limits what injected script can load
   or where it can send data.
4. **Guest ratings come from the client.** On `user-connected` the server
   stores whatever rating the app sends for a guest (`data.rating` in
   `handleUserConnected`, `WebSocketManager.ts`). Elo changes for *registered*
   opponents are computed from it, so a guest who claims 2400 and loses costs
   nothing, and one who claims 400 and wins takes a big chunk of a real
   player's rating. The guest's W/L/D live in the app (`guestStorage.ts`) too.
5. **Guests live too long, in the wrong place.** The app keeps the guest (id
   and stats) in `localStorage` for good, and the guest token lasts 30 days, so
   a guest comes back days later on the same browser. That contradicts "a
   guest is one-time" (above). Meanwhile the server keeps guest records only in
   memory (`GuestManager`), so every deploy or restart wipes them, and a
   cleanup drops them after 24 h idle.
6. **Guest logout doesn't end the guest.** Logout only sets a
   `guestLoggedOut` flag (handoff 8); "Play as guest" resumes the same guest.
   On a shared computer the next person can do that too.

## Facts checked 2026-12-25

- **Production web is same-origin.** The root `build` runs `expo export -p web`
  and the backend serves `mobile/dist` (`serveWebEnabled()` in `server.ts`);
  `mobile/src/config.ts` uses `window.location.origin` in production. So the
  cookie needs no cross-site settings. `FRONTEND_URL`/CORS only matter for dev
  (Expo on :8081 → backend on :4000: different port, **same site**, so a
  `SameSite=Lax/Strict` cookie still works with `credentials: "include"`).
- **The server already sets the cookie.** `setRefreshCookie` in
  `routes/auth.ts` (httpOnly, `secure` and `SameSite=None` in production, path
  `/`), and `/auth/refresh`, `/auth/logout`, `GET /logout` read
  `req.cookies.refreshToken || req.body.refreshToken`. The web app just ignores
  the cookie and stores the body copy.
- **`SameSite=None` in production is unnecessary** (same-origin) and weaker:
  it lets other sites send requests that carry the cookie (CSRF on
  `/auth/refresh` and `/auth/logout`).
- **`RefreshToken.userId` is a plain `String`** (`backend/models/RefreshToken`),
  so guest ids fit without a schema change.
- **The web export has one inline script**: `<script id="_R_">globalThis.__EXPO_ROUTER_HYDRATE__=true;</script>`
  in every HTML file, plus inline `<style>` tags (`expo-reset`,
  `react-native-stylesheet`), and React Native Web injects styles at runtime.
  No third-party origins in `mobile/src` (fonts and images are bundled).
- **Tests that depend on the current storage:** e2e seeds the refresh token into
  localStorage (`e2e/support/test.ts`, `api.refreshTokenFor` in
  `e2e/support/api.ts`) and reads the guest blob (`e2e/support/visitor.ts`). The
  k6 scripts use body tokens (`load/k6/lib/config.js`, `journey.js`), like a
  native client. Artillery mints guest tokens for its own ids
  (`load/artillery/`), which part B forbids.

## The fix

Five parts, one commit (or more) each, in this order (D and E need B; B, D
and E touch the same guest code, so doing them back to back is easiest). Run the unit tests,
`npm run build`, the app lint and Chromium e2e after each.

### Part A: registered users on web, refresh token only in the cookie

**Done 2026-12-25.** `X-Client: native` header; cookie `SameSite=Strict`,
`Path=/auth` (`backend/src/auth/refreshCookie.ts`); Origin check
(`backend/src/origins.ts`); legacy `GET /logout` deleted (nothing called it);
app moves a leftover localStorage token once (`doRefresh` in
`mobile/src/api/client.ts`); e2e signs in through `context.request` (shares the
cookie jar); k6 sends `X-Client: native`. Tests: `__tests__/refreshCookie.test.ts`,
e2e "The session survives a reload, and no script on the page can read its
token". The steps below are kept for reference.

1. **Server: body token only for clients that ask.** Native sends
   `X-Client: native` (or a body flag; pick one and document it) on `/login`,
   `/register`, `/register-guest`, `/auth/refresh`. Only then does the JSON
   carry `refreshToken`. Everyone else gets the cookie only. Native builds are
   not in the stores yet (Expo Go only), so no old clients to keep.
2. **Cookie settings:** `SameSite=Strict` (or `Lax`, decide and write down why),
   `secure` in production, httpOnly, `path=/auth` so the cookie goes only to
   the auth routes. `GET /logout` (legacy) is outside `/auth`: move it under
   the path, drop it, or keep `/` for that route; check who still calls it.
   Clearing must use the same path; also clear the old `path=/` cookie once.
3. **App, web:** `fetch(..., { credentials: "include" })` on the auth calls
   (dev is cross-port), never store the refresh token, start-up calls
   `/auth/refresh` and relies on the cookie. Native keeps secure-store + body.
   Keep the single-flight refresh (handoff 11 tests it, if done by then).
4. **Move existing web users once:** if localStorage still holds
   `refreshToken`, send it in the body to `/auth/refresh` one last time (the
   server answers with the cookie), then delete the key. Remove this after a
   few weeks; note the date in a comment.
5. **CSRF:** with `SameSite=Strict/Lax` and same-origin, cross-site POSTs carry
   no cookie. Also reject `/auth/refresh` and `/auth/logout` when an `Origin`
   header is present and not allowed (cheap second layer).

### Part B: guests get a server-chosen id and a session-long refresh token

**Done 2026-12-25 (B, D and E together: they share the guest code).** One
addition: the socket handshake loads a guest's record before it accepts the
connection, and refuses a guest whose record is gone. `user-connected` stays
synchronous: the first version awaited the load inside it, and `art:match` caught
`find-match` arriving before the guest was online (840 of 880 VUs timed out).

1. **`POST /auth/guest`** (or reuse `/auth/guest-token`): with no credential it
   creates a guest: the **server** picks `guest-<uuid>`, creates its record
   (part D: a `Guest` document, rating 1000, country from the request), stores a refresh
   token for it (same `refreshTokenService`, same rotation and reuse detection,
   a `guest` marker on the record or derived from the id) and returns
   `{ guestId, accessToken }`. The access token is the normal 15-minute one
   with `guest: true`; no more 30-day guest tokens.
2. **The guest cookie is a session cookie**: no `maxAge`/`expires`, so the
   browser drops it when it closes. Same name, path and flags as part A's
   cookie. On native the guest's refresh token is kept **in memory only**
   (not secure-store), so closing the app ends the guest. Note in CLAUDE.md
   that the OS killing a backgrounded app also ends it; that's accepted.
3. **No time limit while playing.** `/auth/refresh` keeps a guest going for as
   long as the browser stays open. The `RefreshToken` row still needs an
   `expiresAt` for the database; make it slide with each rotation (e.g. 30
   days from the last refresh) so it never cuts off an active guest.
4. **Resuming after a reload** is just `/auth/refresh`: the cookie proves the
   guest. `/auth/refresh` must issue `guest: true` access tokens for guest
   families (today it calls `resolveRole` on a user id). **If the guest's
   record is gone** (its TTL ran out, see part D), refuse the refresh and
   revoke the family: the app then starts a new guest.
5. **Never sign a token for a client-chosen id.** Delete `issueGuestToken`'s
   any-id path; `/auth/guest-token { guestId }` goes away (or returns 410).
6. **App:** the app no longer invents the id or keeps a guest blob in
   localStorage (`mobile/src/lib/guestStorage.ts`; see part D for the stats).
   Guests and users share one token path (`getGuestToken` disappears,
   `mobile/src/net/socket.ts` gets simpler).
7. **Sign-up from a guest** (`/register-guest`): keeps proving the guest with
   its access token (works as is), and additionally revokes the guest's refresh
   family and deletes the guest record, so the old guest can't come back.
8. **Existing guests start over** (owner's decision): a stored blob from
   today's app has an id but no server credential. Ignore it (delete the key)
   and treat the visitor as new. Letting them claim the old id once would keep
   the hole open.
9. **Load tests:** Artillery's guest setup (`load/artillery/`) must create
   guests through the new route instead of minting tokens for its own ids.

### Part C: Content-Security-Policy and friends

**Done 2026-12-25.** Enforcing from the start, no helmet: a small middleware in
`backend/src/securityHeaders.ts`. The export has exactly one inline script (the
same `_R_` in every HTML file); the two `eval`s in the bundle are on paths the
web export doesn't take (Node, and native/dev split bundles), and no test saw a
violation. Every e2e test fails on a violation (`e2e/support/csp.ts`), with
`security-headers.spec.ts` as the positive control. HSTS left to Cloudflare:
check the production headers once deployed.

1. Set the headers on every response the backend sends (helmet, or a small
   middleware; the backend has no helmet today). Starting point:
   ```
   default-src 'self';
   script-src 'self' 'sha256-<hash of the _R_ script>';
   style-src 'self' 'unsafe-inline';
   img-src 'self' data: blob:;
   font-src 'self' data:;
   connect-src 'self';
   object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
   ```
   `style-src 'unsafe-inline'` is needed for React Native Web's runtime styles;
   style injection is a much smaller risk than script. **Compute the script hash
   from the built HTML at server start** (it is the same in every file, but
   could change with an Expo upgrade), don't hard-code it. Check `connect-src
   'self'` covers the socket's `ws:`/`wss:` upgrade in WebKit; add the explicit
   `wss://<host>` if not.
2. Also: `X-Content-Type-Options: nosniff`, `Referrer-Policy:
   strict-origin-when-cross-origin`. (HSTS: Cloudflare may already send it;
   check the production response headers before adding it.)
3. Ship as `Content-Security-Policy-Report-Only` first if unsure, but the e2e
   check below makes enforcing from the start reasonable.
4. Dev (Expo on :8081) is not served by the backend, so the CSP only applies to
   the e2e stack and production. Good: the e2e stack is exactly what to test.

### Part D: the server owns guest stats, stored in MongoDB with automatic cleanup

**Done 2026-12-25** (with part B).

Needs part B.

1. **New `Guest` model** (`backend/models/Guest.ts`): `_id` = the guest id,
   `rating` (default 1000), `wins`, `losses`, `draws`, `country`, `expiresAt`.
   A new collection adds no required field to an existing schema, so no
   migration script; say so in the commit.
2. **Cleanup, so old guests don't pile up** (Atlas free tier: 512 MB):
   - **Deleted at once** on logout (part E) and sign-up (part B).
   - **TTL index** on `expiresAt` (`expireAfterSeconds: 0`, like
     `RefreshToken`) for everyone else: a closed browser never says goodbye.
   - **`expiresAt` must never pass while the guest plays** (owner: no time
     limit). Set it to "now + 24 h" on create, on every socket connect and
     disconnect, on every refresh and on every game result. A guest with the
     game open has a socket, and its disconnect pushes `expiresAt` another 24 h
     out, so only a guest gone for a day is deleted. Also push it when a
     socket has been connected for a long time (e.g. an hourly sweep over
     `onlineUsers` that bumps connected guests), since a guest can sit in one
     connection for days.
   - **Refresh-token rows:** they already expire by TTL. When a guest family
     is revoked, set its rows' `expiresAt` to a short time ahead (e.g. 1 day:
     long enough for reuse detection to see a replay) instead of leaving them
     for the sliding 30 days.
3. **`GuestManager` becomes a write-through cache:** load the guest's
   document when they connect (and in `getUserDetails` / the online list if not
   cached), keep it in memory, and save on every change. Its readers can stay
   synchronous on cached guests. The in-memory 24 h cleanup and its interval go
   (the TTL index replaces them); evict a guest from the cache when the
   document is deleted or they've been gone 24 h.
4. **`user-connected` ignores `data.rating`.** The guest plays at the rating
   in their record (1000 for a new guest, then whatever their results made
   it). The app stops sending it (`mobile/src/net/socket-context.tsx`).
5. **Only results change it:** `applyResult` saves the guest document, like
   it saves a user.
6. **The app shows the server's numbers.** Guests get their stats from the
   server (`/api/currentUserData` answers for guests too, or a guest variant),
   and the app keeps no guest stats of its own.
7. **`/register-guest`** copies the stats from the `Guest` document (no more
   comparing them with stats the client sends; drop `guestStats` from the
   request) and deletes it.
8. **Unit tests** in `__tests__/WebSocketManager/guestStats.test.ts` (mock the
   model): a guest who sends `rating: 2400` on connect still plays at their
   stored rating, and a registered opponent's Elo change uses it; connect,
   disconnect and results push `expiresAt` forward; the schema declares the
   TTL index (`Guest.schema.indexes()`); logout and sign-up delete the
   document. A guest survives a restarted `WebSocketManager` (a new instance
   loads the same document).

### Part E: guest logout ends the guest

**Done 2026-12-25** (with part B).

Decided with the owner 2026-12-25: logout must not leave a session that the
next person on the device can pick up. This reverses handoff 8's "Play as guest
resumes the same guest".

1. **Logout revokes the guest's refresh family** (same `/auth/logout` as
   users), clears the cookie / in-memory token, and deletes the guest's
   `Guest` document.
2. **The app warns first:** logging out as a guest says that the guest's
   rating and record will be gone, and offers "Sign up to keep them" (the
   existing register-guest flow) next to "Log out anyway".
3. **"Play as guest" after logout creates a new guest.** Remove the
   `guestLoggedOut` flag and `startupSession`'s resume rule
   (`mobile/src/lib/guestStorage.ts`); start-up becomes: valid session → in,
   otherwise → login screen.
4. **Server:** `handleUserLogout` and the CLAUDE.md "Guest Player System"
   notes about keeping the guest record on logout change accordingly.
5. **E2E:** the guest logout specs (handoff 8 added them) now expect a new
   guest after "Play as guest", and a spec for the warning dialog.

## Tests

- **Backend unit tests:** web login/register/refresh return no `refreshToken`
  in the body and set the cookie with the new attributes; native (`X-Client`)
  gets the body token; refresh by cookie works; logout clears it; a disallowed
  `Origin` is refused. Guest creation picks the id server-side; there is no way
  to get a token for a chosen id; the guest cookie has no expiry (session
  cookie); a guest refresh returns `guest: true`; a refresh for a guest whose
  record is gone is refused; `/register-guest` and guest logout revoke the
  guest family and delete the document. Contract tests stay green.
- **E2E** (`e2e/`): seed sessions with a cookie instead of localStorage
  (`context.addCookies`, or log in through `context.request` so the browser
  context gets the cookie). New specs, all Chromium:
  - after login and reload, `localStorage` holds no refresh token and
    `document.cookie` can't see one (httpOnly), yet the session survives the
    reload;
  - a guest survives a reload, but a new browser context (= browser closed)
    is a new guest; logout then "Play as guest" is a new guest at 1000;
  - a guest survives a backend restart (the stack can restart the backend
    process against the same in-memory MongoDB: add a test-only way if there
    is none) with their rating and record;
  - **no CSP violations** on login, lobby, game and admin
    (`page.on("console")` for CSP errors, or a `securitypolicyviolation`
    listener added with `addInitScript`), and the socket still connects;
  - update `e2e/support/visitor.ts` if the guest blob changes.
  Then the full browser matrix once (`npm run test:e2e:all`): cookies,
  `SameSite` and CSP are exactly where WebKit and Firefox differ.
- **Load:** `art:match` and `k6:smoke` still pass (k6 sends `X-Client: native`).

## Done when

- On web no refresh token is ever in localStorage or readable by JS; the cookie
  is httpOnly, `secure` in production, `SameSite=Strict/Lax`, path `/auth`.
- The server picks guest ids; no route signs a token for a client-chosen id.
- The backend sends a CSP (enforced) and the e2e run shows no violations.
- A guest lasts until logout or browser/app close, with no time limit while
  playing, and survives deploys; the server owns their stats (a `Guest`
  document) and nothing the client sends sets a guest's rating; the app keeps
  no guest data in localStorage.
- Old guests clean themselves up: deleted on logout/sign-up, otherwise by the
  TTL index a day after they were last seen; never while connected.
- Guest logout revokes the guest's session, after a warning that offers
  sign-up; "Play as guest" afterwards is a new guest.
- Unit, contract, app lint, Chromium e2e and the full matrix once are green;
  `npm run build` passes; `art:match` and `k6:smoke` pass.
- CLAUDE.md "Authentication" and "Guest Player System" describe the new flow
  (web cookie / native body, one-time server-issued guests stored in MongoDB
  with TTL cleanup, guest logout, CSP), the comment in `mobile/src/lib/storage.ts` is updated, and this
  file is deleted and the README updated.
