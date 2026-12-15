# Handoff 8 — "Log out" doesn't log a guest out

Read `README.md` in this folder first. **App fix**, followed by an e2e test.
Owner's decision: needs addressing.

## What happens

A guest presses "Log out (guest)", lands on the login screen, reloads the page,
and is back in the lobby as the same guest.

Cause (`mobile/src/auth/auth-context.tsx`): `logout` only calls the API and
resets state. The guest record stays in storage (`"guestPlayer"` in
localStorage), and the start-up effect falls back to any stored guest when
there's no refresh token, so it logs them straight back in.

## Choose the behaviour

The guest record **is** the guest's stats (rating, wins, losses), with no
copy on the server that survives a restart. So simply deleting it on logout
throws away their progress. Recommended:
- On logout, keep the guest record but store a "logged out" flag. On start-up,
  if the flag is set, show the login screen instead of resuming the guest.
- "Play as guest" clears the flag and resumes the **same** guest
  (`playAsGuest` already reuses `getGuestData()`), so their stats survive.
- Signing in or registering clears the guest as it does today.

Also check the server side: the guest's socket should leave the online list
(`user-logout`) the same way a registered user's does.

## Tests

- E2E in `e2e/specs/auth.spec.ts` (the `players.visitor()` fixture and
  `Visitor.playAsGuest()` exist): play as guest, log out, reload → login screen;
  then "Play as guest" → same guest name and rating as before.
- Unit test for the start-up decision if it's pulled into a small function.
