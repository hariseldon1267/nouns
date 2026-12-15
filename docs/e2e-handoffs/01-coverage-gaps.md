# Handoff 1 — Coverage gaps

Goal: cover the scenarios a reviewer of a QA portfolio expects and that the suite
currently skips. Each section below is one spec file (or a `describe` in one) and
can be done by a separate session. Read `README.md` in this folder and
`e2e/README.md` first.

Conventions recap: create users with `players.create(label)`, arrange state with
`api`, act through page objects, assert visible outcomes; literal step titles;
no `waitForTimeout`. New testIDs go on the React Native components in
`mobile/src/...` (rendered as `data-testid`) and their locators in `e2e/pages/`.

## A. Word validation failure paths — `specs/word-validation.spec.ts`  ✅ DONE (2026-12-15)

Done: one test per reachable rejection (too short, no new letter, new letter
unused, not in dictionary, already used, starting word), each asserting the
toast (`word-error`), that the turn did not pass (`turn-indicator`) and that
scores are unchanged (`player-score`). "Same letter twice" and "letters must be
connected" are unreachable from the UI (selection only accepts unselected,
adjacent tiles), so they're not tested here.

**Finding (fixed 2026-12-15):** `handleSubmitWord` used to copy the client's
whole `gameGrid` over the board and never checked adjacency, that the word
matched the selected cells, or that only one letter was added, so a modified
client could rewrite the board. The server now validates every move against
its own grid and builds the new grid itself (`backend/src/moveValidation.ts`;
unit tests in `__tests__/moveValidation.test.ts` and the "forged moves" block
of `gameFlow.test.ts`). Not done: a raw-socket e2e test. A second socket for
the same user takes over their `onlineUsers` entry and disconnects the browser
from the game, so it needs a different approach.

Original brief:

Nothing currently tests a rejected move. Two layers produce errors:

- **Client-side** (`validate()` in `mobile/src/game/game-context.tsx`), shown
  without a server round-trip: "Word must be at least 2 letters long", "You must
  place a new letter", "Must use the new letter you added", "Cannot use the same
  letter twice", "Letters must be connected".
- **Server-side** (`submit-word-failure` in `backend/src/WebSocketManager.ts`):
  "Word not found", "Word already used", "Can't use starting word".

The error appears in a toast (`wordError` in `mobile/src/app/game.tsx`, ~line
264) that has **no testID** — add `testID="word-error"` and a
`GamePage.expectError(text)` assertion. Use the scripted board
(`support/board.ts`): e.g. place a letter and trace a non-word for "Word not
found"; play CAT then try CAT again on the next own turn for "Word already used"
(needs a second free cell — extend `SCRIPTED_GRID` or add a second scripted board
rather than mutating the existing one, which other specs rely on); the starting
word is random, so for "Can't use starting word" read it via `api.games()`
(`startingWord`) or load a board whose middle row is a known word.

Also assert the turn did **not** pass and the score didn't change after a
rejection (the opponent still sees "Opponent's turn").

A table-driven test (`for (const c of CASES) test(...)`) reads well here.

## B. Authentication through the UI — `specs/auth.spec.ts`  ✅ DONE (2026-12-15)

Done: login, wrong password, logout (+ reload), register, registration
validation (short / invalid / taken username, taken email), play as guest,
guest → account keeping stats (after the guest really wins a game; also
re-checks the guest word-lookup bug) and starting fresh. New `players.visitor()`
fixture, `LoginPage`, `SignUpPage`. App bugs found and fixed: a taken email
showed only "Registration failed"; after a guest signed up, two lobby screens
were mounted (`register.tsx` used `router.replace`). Left for the owner:
- A guest who signs up stays in other players' online list as "Guest-…" for
  10 s (the disconnect grace period in `handleDisconnect`); inviting that ghost
  does nothing. `/register-guest` could drop the old guest id immediately.
- "Log out (guest)" then reload logs the guest straight back in (guest data in
  localStorage is kept on logout). Possibly intended, to keep guest stats.

Original brief:

Every test logs in via the API. Cover the real forms (`mobile/src/app/login.tsx`,
which has **no testIDs** — add them: email, password, username, submit, mode
toggle, guest button, error text; and `register.tsx` for guest conversion):

1. Log in with valid credentials → lobby shows the user name.
2. Wrong password → error "Login failed. Check your email and password.", stays
   on login.
3. Register a new account (unique name via `uniqueName()` in `support/api.ts`) →
   lands in the lobby.
4. Registration validation: username too short / invalid chars / taken; email
   taken. Messages come from `backend/src/routes/auth.ts`.
5. Play as guest → lobby shows the guest banner.
6. Guest → registered conversion via the banner (`/register`), keep-stats vs
   fresh. Verify stats carried over.
7. Logout returns to the login screen and a reload stays logged out.

These need an **unauthenticated** context: add a `players.anonymous()` (or a
`guestPage`) fixture that returns a plain page in a fresh context (still closed
by the fixture). Keep the fast API login for every other spec.

## C. Reconnect — `specs/reconnect.spec.ts`  ✅ DONE (2026-12-15)

Done: reload mid-game on your turn (same board, scores, turn, running clock;
then play on to the end), reload in pre-game (back in pre-game, sees the
opponent is ready, game starts), reload in the lobby with a sent invite (still
pending, can be accepted), and a guest reloading mid-game. App bugs found and
fixed: a reload during pre-game dropped the player onto the board with a frozen
clock while the opponent was still in pre-game; a guest who reloaded mid-game
lost the game (no token for the restore call, and the server skipped all
reconnect handling for guests). Unit tests added in `connection.test.ts`.

Original brief:

High-risk area for a socket app, untested. Mid-game, `alice.page.reload()` →
she's back on the board with the same letters, scores, whose-turn and a running
timer; Bob is unaffected. Also: reload during pre-game, and reload in the lobby
with a pending sent invite (the `sent-invites` restore path in
`WebSocketManager.ts` ~line 325) — Alice should still see "Cancel".
The fixture's init script now only seeds the refresh token if none is stored, so
reloads keep the rotated token (see `support/test.ts`).

## D. Remaining flows (smaller; can share one session)  ✅ DONE (2026-12-15)

Done: draw (`game-end.spec.ts`, `fillGrid` takes `scores`), invite cancel and
pre-game cancel (`lobby.spec.ts`), chat (`chat.spec.ts`), Enter/Escape
(`keyboard.spec.ts`; the Enter test fails if the capture-phase listener is
reverted), admin access control (`admin.spec.ts`; `seedUser` takes
`role: "admin"`, `players.create(label, { admin: true })`). No `eloDraw()`
helper: a real draw changes **no** ratings (only the draw count), so the draw
test uses equal ratings. Left for the owner:
- The pre-game screen promises a draw rating change of `K * (0.5 - expected)`
  (non-zero when ratings differ), but a real draw changes no ratings. One of
  the two is wrong.
- `game-state-update` / `game-start` send the whole game, including both
  players' **email addresses**, to both clients (visible in dev tools).

Original brief:

- **Draw**: scores equal when the board fills. `api.fillGrid` hard-codes 45–42;
  give it an optional `scores` parameter (default unchanged) and set e.g. 45–45,
  then CAT/DOG → "Draw!" and rating change from `elo`… note `elo()` only models
  win/loss — the backend's draw formula is `K * (0.5 - expected)`
  (`WebSocketManager.ts` ~line 426); add a `eloDraw()` helper mirroring it.
- **Pre-game cancel**: either player presses `back-to-lobby` → both return to the
  lobby (`pre-game-cancelled`).
- **Invite cancel**: Alice invites then cancels (`cancel-btn`) → Bob's Accept
  disappears (`invite-cancelled`).
- **Chat**: on the wide layout chat is inline (`chat-input` + Send). Alice sends,
  Bob sees the bubble. (Phone layout uses a modal — cover in handoff 2's phone
  project.)
- **Keyboard shortcuts** (web): select a word, press Enter → submitted; Esc →
  selection cleared. Regression guard for the bug where the focused cell ate the
  Enter key (see `mobile/src/app/game.tsx`, capture-phase listener).
- **Admin access control**: a regular user opening `/admin` is turned away; an
  admin sees the dashboard. Needs a way to seed an admin — extend
  `/api/test/seedUser` with an `isAdmin`/role flag (check `backend/models/User.ts`
  and `makeAdmin.ts` for the field).

## Done when  ✅ (2026-12-15: all four sections done)

Each new spec passes on all three browsers with `--repeat-each=5`, the generated
description is committed, and `e2e/README.md`'s structure section lists the new
files.
