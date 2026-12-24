# Handoff 17: Socket handlers trust ids sent by the client (security)

Read `README.md` in this folder first.

Found 2026-12-25 while writing the Socket.io load tests (`load/`). **Not fixed yet.**

## The bug

The socket handshake verifies the client's token and puts the verified id on
`socket.data.userId` (`setupAuthMiddleware` in
`backend/src/WebSocketManager.ts`). Only `user-connected` uses that id. Every
other handler takes the acting player's identity from the **event payload**
(`userId`, `playerId`, `fromUserId`, `senderId`, ...). Any client can type any
id into those fields.

The handshake is also **lenient**: a missing or invalid token still connects
(comment: "during the migration"). `user-connected` then falls back to the
id the client claims. So a client with no token can claim to be any user.

### What an attacker can do today

The worst case, and easy to do: **make your opponent forfeit.** Both players
know the `gameId`. While losing, send
`quit-game { gameId, playerId: <opponent's id> }`. The server lets the opponent
"quit", you win, and Elo moves for both of you. Registered players' ids are
visible to every client (online list, game payloads).

| Event (handler) | Trusted field | Abuse |
|---|---|---|
| no token + `user-connected` (`handleUserConnected`) | `data.userId` / string | Claim any id: `onlineUsers` now points the victim's id at the attacker's socket. The attacker gets the victim's invites and game events, and passes the `submit-word` turn check (`socket.id === onlineUsers.get(game.turn)`) as the victim. |
| `quit-game` (`handleQuitGame`) | `data.playerId \|\| data.userId` | Make any player of a known game forfeit (see above). |
| `debug-fill-grid` (`handleDebugFillGrid`) | none: no check at all, **not gated to tests** | Overwrite any game's grid and set the scores to 45/42, **in production**. Neither the app nor e2e emit it (grep finds nothing in `mobile/src` or `e2e/`). |
| `cancel-pre-game` (`handleCancelPreGame`) | none | Cancel any pre-game whose `gameId` you know. |
| `player-ready` (`handlePlayerReady`) | `data.playerId` | Mark your opponent ready, which skips their consent in the pre-game lobby. |
| `send-chat-message` (`handleSendChatMessage`) | `data.senderId` | Post chat messages as your opponent. Its "security check" only checks that `senderId` is *a* player of the game. |
| `find-match` / `cancel-find-match` (`MatchmakingManager`) | `data.userId` | Put another online user in the queue, which pulls them into a pre-game, or take them out of it. |
| `send-invite` / `cancel-invite` (`InviteManager`) | `data.fromUserId` | Send invites in someone else's name, or cancel theirs. |
| `accept-invite` (`InviteManager.handleAcceptInvite`) | `data.toUserId`, `data.fromUserId` | Accept an invite *addressed to someone else*, which starts a game for two other players. |

`submit-word` itself is fine **once the handshake is strict**: it checks the
socket, not a payload id. `user-logout` also uses the socket.

## The fix

1. **Strict handshake.** In `setupAuthMiddleware`, reject a connection that
   has no valid token: `next(new Error("unauthorized"))`. The app always sends
   one (`mobile/src/net/socket.ts`: an access token, refreshed if needed, or a
   guest token). But it can send `null` (a guest without stored data, or a
   failed refresh). Check that the app handles `connect_error` without
   looping, for example by sending the user to the login screen. The old
   Next.js frontend that the "migration" comment protected is gone. The
   comment in `socket.ts` ("Mirror of ... frontend/pages/index.tsx") is
   stale too.
2. **Take the actor from the socket, never from the payload.** Add one small
   helper, such as `actorOf(socket): string | null` → `socket.data.userId`,
   and use it in every handler in the table. Pass `socket` to the handlers
   that don't receive it yet (`handleQuitGame`, `handleCancelPreGame`, and
   the matchmaking cancel). For a payload id field, either ignore it or reject
   the event when it differs from the actor. Rejecting is better: it is
   explicit, and a test can see it. Check the existing unit tests before
   choosing.
3. **For game events, also check membership:** the actor must be
   `player1.id` or `player2.id` of `games[gameId]` (quit, ready, cancel
   pre-game, chat). For invites: `accept-invite` only when the actor is the
   invite's `toUserId`; `send-invite`/`cancel-invite` only as `fromUserId`.
4. **`debug-fill-grid`: delete it.** Nothing uses it. If a test needs a nearly
   full board, the test-only HTTP routes (`/api/test/updateGameState`) already
   do that, and those are impossible in production (`runtimeFlags.ts`).
5. **The app can stop sending the ids** (`mobile/src/lobby/use-lobby.ts`,
   `mobile/src/game/game-context.tsx`, `mobile/src/net/socket-context.tsx`).
   Optional: if the server only ignores them, sending them does no harm.
   Don't change the server → client payloads. Those are the zod contracts,
   and this fix doesn't touch them.

## Tests

- **Backend unit tests** (`backend/src/__tests__/WebSocketManager/`, Jest,
  fully mocked). The mock sockets there mostly have **no `socket.data`** and
  rely on claimed ids, so they need `data: { userId }` once the handlers read
  the socket. Expect to update the helpers in `connection.test.ts` and the
  flow tests. Add a `security.test.ts` with one case per row of the table:
  an event with a spoofed id (or from a non-player) changes nothing and emits
  nothing to the victim. The opponent-forfeit case is the one that must not
  regress.
- **Handshake:** the middleware rejects a connection with no token or an
  invalid one, and accepts a valid user token and a valid guest token.
- **Contract tests** (`__tests__/contracts/`) drive a whole game: they must
  stay green.
- **E2E:** the normal flows (invite, matchmaking, quit, chat, reconnect) must
  still pass: `npx playwright test --project=chromium --project=mobile-chrome`.
  An e2e test for the attack isn't needed. The unit tests cover it more
  precisely.
- **Load tests** (`load/artillery/socket-steps.cjs`) send their own ids, and
  those match their tokens, so they should keep working. Run `npm run
  art:match` once as a check.

## Out of scope, owner's decision: guest identity

`POST /auth/guest-token` signs a token for **any** `guest-...` id it is given
("guests are anonymous", `backend/src/routes/auth.ts`). Guest ids are public
(they appear in the online list). So even after this fix, anyone can get a
valid token for an existing guest and act as that guest. Fixing that means
the server picks the guest id and the client keeps the token as its secret.
That is a bigger change, touching guest sign-up and the stats carry-over in
`/register-guest`. Raise it with the owner. Don't fold it into this handoff.

## Done when

- Every handler in the table takes the actor from `socket.data.userId`, and
  the handshake rejects connections without a valid token.
- `debug-fill-grid` is gone.
- The new security tests pass. Unit, contract and Chromium e2e runs are
  green, and `npm run build` (type check) passes.
- CLAUDE.md "Socket Events" / "Authentication" mention the rule: the actor
  comes from the token, payload ids are never trusted.
- This file is deleted, and the README's table and notes are updated.
