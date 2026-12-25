# Handoff 19: Running games survive a deploy

Read `README.md` in this folder first.

Found 2026-12-25 while planning handoff 18 (owner asked what a deploy does to
guests). Owner's decision: fix it, with cleanup so nothing piles up in the
database. **Not started.** Handoff 18 is done (2026-12-25): guests already
live in MongoDB with a write-through cache (`backend/src/GuestManager.ts`,
`backend/models/Guest.ts`); use the same approach for games, and read the
lessons from it below.

## Lessons from handoff 18 (read before part B)

- **Load in the socket handshake, not in `user-connected`.** Handoff 18 first
  awaited the guest's record inside `handleUserConnected`; the app or a script
  sends its next event right behind `user-connected`, and that event ran before
  the user was online (Artillery: 840 of 880 VUs timed out; finding 6 in
  `load/README.md`). The fix: `setupAuthMiddleware` in `WebSocketManager.ts`
  loads the guest record before it accepts the connection, and
  `handleUserConnected` stays synchronous. Load a player's game there too
  (find the game document by player id), so every handler finds it in memory.
  Handlers that may still miss (an event for a game loaded by nobody yet) must
  await the load *before* doing anything else with the game.
- **Test event ordering through the real handshake and listeners**, sending
  events back to back without awaiting between them ("events sent back to
  back" in `__tests__/WebSocketManager/security.test.ts`). Suites that put
  users into `onlineUsers` by hand hide this class of bug.
- **Test helpers for Mongoose models**: `__tests__/helpers/fakeGuestModel.ts`
  is an in-memory model (create, findOneAndUpdate().lean(), updateOne,
  updateMany, deleteOne); a fake Game model in the same style keeps the suites
  fast and DB-free. `test:unit` lists its ignore patterns on the command line,
  so keep `/src/__tests__/helpers/` in it.

## The problem

Everything about live play is in server memory (`backend/src/state.ts`:
`onlineUsers`, `games`; plus `TimerManager`, `InviteManager`,
`MatchmakingManager`). Every deploy or restart (Render starts a new instance
and stops the old one) wipes it:

- **Running games disappear.** No result, no rating change, no message. The
  players' sockets reconnect to the new instance, `GET /api/getCurrentGameState`
  answers 404, and the app drops them in the lobby
  (`restore` in `mobile/src/game/game-context.tsx`) as if nothing happened.
- Pending invites, the matchmaking queue and turn timers are lost too. Those
  are short-lived; losing them is acceptable (players re-invite or re-queue),
  but the app should not show stale state for them.
- The server has no shutdown handling (no `SIGTERM` handler anywhere in
  `backend/src`).
- `backend/models/Game.ts` exists but is an unused stub (`word`, `player`).

It also ties the app to a single instance: a second instance would not see
the first one's games. Running several instances is **not** a goal here, but
don't make it harder.

## The fix

Two parts, in this order. Part A is small and useful on its own; part B is the
real fix.

### Part A: shut down cleanly

1. Handle `SIGTERM` (and `SIGINT` for local runs) in `server.ts`: stop
   accepting connections, then deal with every running game, then close
   Socket.io and MongoDB, then exit. Check Render's shutdown grace period
   (the time between `SIGTERM` and kill) and stay well inside it.
2. Until part B lands, a running game ends as **"Server restarting"**: no
   rating change for either player, a `game-ended` with that reason (add it to
   the contract in `backend/src/contracts/payloads.ts` if the reason values are
   restricted). The app shows it like any other end reason.
3. Once part B lands, shutdown instead **saves** every running game (part B
   step 3) and tells the clients to reconnect; nothing ends.
4. Unit test: the shutdown function ends (later: saves) every game and emits
   to both players; the process-signal wiring stays a thin layer around it.

### Part B: save games to MongoDB and pick them up again

1. **Replace the `Game` stub** with the real game: everything in the `Game`
   interface in `WebSocketManager.ts` (players with score, words, readiness,
   rating at start, country; grid; turn; last submitted word and cells;
   starting word; messages; word definitions; rating changes), plus
   `turnEndsAt` (a timestamp, see step 4) and `expiresAt` (cleanup, step 5).
   Check where the stub was ever used before replacing it (grep: nothing in
   `src` uses it today). It changes an existing schema: write a migration in
   `backend/migrations/` that drops any old `games` documents (project rule:
   schema changes come with a migration).
2. **Save on every change:** creation (pre-game), ready, each move, turn
   expiry, chat. One write per event; a game has at most ~25 moves, so the load
   is small (check it with `art:match`, see Tests).
3. **The in-memory `games` stays the working copy** (a write-through cache,
   like guests in handoff 18): handlers read memory, write both. On a cache
   miss (a new instance after a deploy), load the game from MongoDB: in
   `handleUserConnected`, in `GET /api/getCurrentGameState`, and in each game
   handler before it gives up with "game not found". **Load lazily, not at
   start-up:** during a deploy the old and new instances run side by side for
   a moment, and a new instance that loads everything at start could act on
   games the old one is still playing. Part A's shutdown saves the final state
   before the old instance lets go. Where to load: see "Lessons from handoff
   18" above (the handshake, not `user-connected`).
4. **Timers from a timestamp.** Store `turnEndsAt` instead of relying on
   `TimerManager`'s in-memory countdown. When a game is loaded, restart its
   timer for the time left; if `turnEndsAt` has passed, apply the missed turn(s)
   the normal way (`handleTurnExpiry`), so a deploy can't freeze a game or skip
   a forfeit. `timer-start` on reconnect sends the time left, as it does now.
5. **Cleanup, so finished and abandoned games don't pile up** (Atlas free tier:
   512 MB):
   - **Deleted at once when a game ends** (full board, quit, forfeit,
     cancelled pre-game). The result lives on in the players' ratings and
     W/L/D; there is no game history feature (if one is wanted later, that's
     a separate collection of small result records, not live games).
   - **TTL index** on `expiresAt` (`expireAfterSeconds: 0`, like
     `RefreshToken`) as the safety net for games nobody finished (both players
     gone, a crash mid-end). Push `expiresAt` to "now + 24 h" on every save.
     A game whose players vanish still ends by missed-turn forfeits within a
     few minutes once loaded, so 24 h is generous.
   - **Pre-games** (invite accepted, nobody ready yet) too: same document,
     same rules.
6. **Players reconnect to their game.** Nothing changes for the app if the
   server loads the game on reconnect: `restore` already handles an existing
   game. Check the app's behaviour when its socket drops and comes back mid-turn
   (the e2e reconnect specs cover a reload, not a server restart).
7. **What stays in memory, on purpose:** online users (rebuilt as sockets
   reconnect), invites, the matchmaking queue. Write that down in CLAUDE.md
   so nobody "fixes" it by accident. After a restart the app should not show a
   sent invite or "searching for a match" that the server no longer knows
   about: the server already re-sends `sent-invites` and
   `searching-for-match` on `user-connected`; check the app clears its state
   when they don't come.

## Tests

- **Unit** (`__tests__/WebSocketManager/`, mocked model): each event saves the
  game; a game missing from memory is loaded from the model on reconnect, on
  `getCurrentGameState` and in a handler; a game whose `turnEndsAt` passed
  while nobody held it applies the missed turn on load; ending a game deletes
  its document; the schema declares the TTL index (`Game.schema.indexes()`);
  shutdown saves (part A: ends) every running game. Contract tests stay green.
- **E2E** (`e2e/`): a game survives a deploy: two players mid-game, then
  `deployFreshBackend()` (`e2e/support/deploy.ts`, built in handoff 18: a new
  backend process on the stack's database, on a free port; the shared
  backend can't be restarted mid-run) and both players open it. They are back
  in the same game with the same board, scores and turn, and can play on.
  Both players must move to the new backend. See "A guest survives a deploy"
  in `e2e/specs/auth.spec.ts`. Chromium only.
  **Catch:** the stack's own backend keeps running (it serves the other
  tests), still holds the game in memory and **its turn timer keeps going**:
  it would expire the turn and save over the new backend's state. So before
  `deployFreshBackend()`, the old backend must let go of that one game the way
  a shutdown would (save it, drop it from memory, stop its timer). Expose part
  A/B's per-game release as a test-only route (`/api/test/...`, see
  `backend/src/server.ts` `testRouter`), so the spec does exactly what a real
  shutdown does, for one game. A real deploy stops the old process, so this is
  only a test-harness concern.
- **Load:** run `art:match` before and after part B and compare the latency
  numbers in `load/reports/` (one database write per move is added).

## Done when

- A deploy (simulated by a restart) leaves running games playable, with board,
  scores, turn and remaining turn time intact; until part B, they end as
  "Server restarting" with no rating change instead of vanishing.
- Finished games are deleted at once; abandoned ones by the TTL index within a
  day; nothing else piles up.
- Unit, contract, app lint and Chromium e2e green; `npm run build` passes;
  `art:match` passes and the report is compared with the one before.
- CLAUDE.md describes what is saved (games, and guests from handoff 18), what
  stays in memory on purpose, and the shutdown; this file is deleted and the
  README updated.
