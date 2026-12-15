# Handoff 6 — Don't send other players' email addresses to clients

Read `README.md` in this folder first. This is an **app fix (privacy)**,
followed by tests. Owner's decision: emails must be hidden.

## The leak

Nothing shows the emails on screen, but they're in the socket messages, so
anyone can read them in the browser's dev tools:

- **Online players list** (`online-users-update`, `broadcastOnlineUsers` in
  `backend/src/WebSocketManager.ts`): `User.find(..., "email userName rating country")`
  sends the email of **every registered player online** to everybody. This is
  the worst one.
- **Game payloads**: `getUserDetails` puts `email` on both players. It reaches
  the opponent via `pre-game`, `game-start` (sends the raw game object),
  `game-state-update` (`sanitizeGame` is just a copy, it removes nothing; two
  emits around line 1266 skip even that) and `GET /api/getCurrentGameState`
  (`server.ts`).
- Check the invite object sent with `receive-invite` / `sent-invites` too.

A player's **own** email is fine (`/api/currentUserData`, the profile) and so is
the admin users page (`mobile/src/app/admin/users.tsx`, admin only).

## What to do

1. Stop putting `email` on anything that goes to another player: drop it from
   the `User.find` projection in `broadcastOnlineUsers`, from `getUserDetails`
   and the `Game` player type, and make `sanitizeGame` an explicit allow-list
   used by **every** emit of a game (including `game-start` and the REST
   endpoint).
2. The client falls back to email for display names
   (`mobile/src/app/index.tsx:203` `user.userName || user.email`,
   `mobile/src/game/game-context.tsx:54`). Old accounts may have no
   `userName`; the server should send a fallback name (for example the part of
   the email before `@`, or "Player") instead, so the client never needs the
   email. Check whether any users actually lack `userName` before choosing.
3. The guest objects use `email: "Guest-…"` as a name; rename or drop that
   field in the same change so `email` means one thing.
4. Unit tests: online list, pre-game, game-start and game-state payloads
   contain no `email`.
5. E2E (portfolio-worthy): listen to the socket frames in Playwright
   (`page.on("websocket")` → `framereceived`) and the REST response, play to
   a game, and assert the opponent's email never appears in anything the
   browser received.

## Done when

No email of another player reaches a client, names still display everywhere,
unit and e2e tests pass on all browsers.
