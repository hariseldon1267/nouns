# Handoff 7 — Old guest name stays in the online list after sign-up

Read `README.md` in this folder first. **Small app fix.** The owner isn't sure
it's worth fixing; it's cheap, so it is (if it turns out to be risky, write up
why and stop).

## What happens

A guest who signs up (`/register-guest`) gets a new user id. Their socket
reconnects as the registered user, but the old `guest-…` id stays in
`onlineUsers` for **10 seconds**: other players see both "Guest-abc123" and
the new name, and can even invite the ghost.

Cause: `handleDisconnect` in `backend/src/WebSocketManager.ts` (around line 788)
keeps every disconnected user for 10 s so a page reload doesn't drop them.
That grace period is right for reloads, but a guest who just became a
registered user is never coming back.

## What to do

Remove the guest straight away when the conversion happens. Options, simplest
first:
- In `/register-guest` (`backend/src/routes/auth.ts`), after the user is
  created, tell the socket layer to drop the old guest id: clear its disconnect
  timeout, delete it from `onlineUsers`, remove it from the matchmaking queue,
  move or cancel its pending invites, then `broadcastOnlineUsers()`. The route
  needs access to the `WebSocketManager` instance (see how `server.ts` creates
  it).
- Or let the client say so: on reconnect after sign-up, `user-connected` carries
  the previous guest id (the client knows it until `clearGuestData`), and the
  server drops it if the guest's token proves it's the same person. More moving
  parts; prefer the first.

Keep the 10 s grace for ordinary disconnects.

Tests: a unit test in `backend/src/__tests__/WebSocketManager/connection.test.ts`
style, and an e2e test in `e2e/specs/auth.spec.ts`: guest A and player B in the
lobby, A signs up, B's list shows A's new name and **no** "Guest-…" row, with
no waiting (the default expect timeout is shorter than 10 s, so the test will
fail on the current code; check that it does).
