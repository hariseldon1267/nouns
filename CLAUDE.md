# Wordy Game - Claude Context

> **Note**: Ask Claude to update this file when making significant changes to architecture, features, or deployment setup.

## Project Overview
Wordy is a multiplayer word game built with an Express.js/TypeScript backend and an Expo (React Native) app for iOS, Android and web. Players take turns creating words on a 5x5 grid, starting with a random 5-letter word in the middle row.

## Architecture
- **Backend**: Express 5 with TypeScript, Socket.io for real-time communication
- **Frontend**: Expo (React Native + React Native Web) in `mobile/`; the backend serves its web export
- **Database**: MongoDB Atlas with Mongoose
- **Authentication**: Passport.js with express-session
- **Deployment**: Render (backend) with Cloudflare proxy

## Key Files Structure
```
backend/
├── src/
│   ├── server.ts - Main Express server with routes and session config
│   ├── shutdown.ts - SIGTERM/SIGINT wiring (see "Deploys and restarts")
│   ├── GameStore.ts - running games saved to MongoDB (write-through cache)
│   ├── WebSocketManager.ts - Socket.io event handling and game logic
│   ├── passportConfig.js - Authentication strategy
│   └── utils.ts - Helper functions (random word selection)
├── models/
│   ├── User.js - User schema
│   ├── Word.js - Word dictionary schema
│   └── Game.ts - a live game (pre-game until it ends), TTL index
└── dbscript.ts - Database seeding script (41,492 words)

mobile/
└── src/
    ├── app/ - Expo Router screens (lobby `index.tsx`, `game.tsx`, auth, admin)
    ├── game/game-state.ts - game state rules as a pure reducer (unit-tested)
    ├── game/game-context.tsx - GameProvider: socket events → reducer, timers, emits
    ├── game/selection.ts - board selection and word rules (pure, unit-tested)
    └── auth/auth-context.tsx - session bootstrap, login, guests
```

## Current Status

### ✅ Completed Features
1. **Authentication System**
   - Fixed middleware order (passport before routes)
   - Production session config with MongoDB store and proxy support
   - Proper cookie handling for Render/Cloudflare deployment
   - Guest player system (one-time players, server-owned stats; see below)
   - Registration page (`/register`) for new users and guest conversion

2. **Guest Player System** (one-time players, owner's rule)
   - A guest lasts until they log out or close the browser (phone: close the app; the OS killing a backgrounded app ends it too), with no time limit while playing. "Play as guest" always starts a new guest at 1000
   - The server picks the guest id (`POST /auth/guest`) and owns the stats: a `Guest` document in MongoDB (`backend/models/Guest.ts`), cached in memory by `GuestManager` and saved on every change, so deploys don't end guests. Nothing the client sends sets a guest's rating; the app keeps no guest data
   - Cleanup: the record is deleted on logout and sign-up, otherwise by a TTL index a day after the guest was last seen (connect, disconnect, refresh, results and an hourly sweep over connected guests push `expiresAt`), so a connected guest never expires
   - Logout warns first (the guest's results will be gone) and offers sign-up
   - Convert to a registered account with `/register-guest`: stats come from the server record (or start fresh), and the guest ends

3. **Database Setup**
   - Optimized word seeding with batch inserts (1000 words at a time)
   - All 41,492 dictionary words successfully populated
   - User seeding script (`seedUsers.ts`) for test accounts

4. **Word Validation System**
   - Backend validates: word exists in DB, not already used, not starting word
   - Frontend shows error messages for failed validations
   - Error overlay doesn't cause layout shifts (fixed positioning)

5. **Game Flow**
   - Real-time multiplayer with Socket.io
   - Turn-based gameplay with 90-second timers
   - Score tracking and game end detection
   - Support for guest vs registered and guest vs guest games
   - Elo rating system with proper calculation for all player types

### Key Technical Solutions
1. **Session Issues**: Added `proxy: true` and `saveUninitialized: true` for production
2. **Database Performance**: Batch inserts instead of individual operations
3. **User Feedback**: Non-intrusive error overlay for word validation failures

## Game Logic
- Players select adjacent cells to form words (minimum 2 letters)
- Words must be in dictionary and not previously used
- The server validates every move against its own grid (`backend/src/moveValidation.ts`): one new letter in an empty cell, an orthogonal chain of cells through it, word letters matching the board. The client's `gameGrid` is ignored.
- Board letters: a cell only takes a letter of the game's alphabet (`mobile/src/game/alphabet.ts`, English A–Z for now; a Cyrillic look-alike or a digit is wiped as it's typed, with a hint in the word-error toast: "switch your keyboard" for another script's letter, "only letters A–Z" otherwise; `letterRejection`). Kept per language for a future Kazakh version; the server's `LETTER` in `moveValidation.ts` must match.
- Errors: `backend/src/errorHandler.ts` is the last middleware and turns every error (malformed JSON, a throwing async handler) into a JSON reply; route handlers guard `req.body ?? {}` (Express 5 leaves it undefined without a JSON body).
- Security headers: `backend/src/securityHeaders.ts` sends an enforcing Content-Security-Policy (scripts only from this origin plus the web export's inline `_R_` script, by a hash read from `mobile/dist` at start-up; `style-src 'unsafe-inline'` for React Native Web; `connect-src 'self'`), `nosniff` and `Referrer-Policy` on every response. Anything the web app loads from another origin needs a CSP change first. Every e2e test fails on a CSP violation (`e2e/support/csp.ts`).
- Privacy: anything sent about *another* player goes through the allow-lists in `backend/src/publicPayloads.ts` (`toPublicGame`, `toPublicOnlineUser`): names, never emails. Only a player's own email reaches their client (`/api/currentUserData`) and the admin page.
- Contract: the shape of every server → client payload (socket events and `GET /api/getCurrentGameState`) is a zod schema in `backend/src/contracts/payloads.ts`. Backend builders are typed with the inferred types; the app imports them with `import type ... from "@contracts/payloads"` (tsconfig path; its `zod` resolves to the app's own copy), so a dropped or renamed field fails `tsc` on both sides. Runtime imports of `@contracts` from the app are a lint error (the schemas are backend code). `backend/src/__tests__/contracts/` drives a whole game and checks every emit against its schema; schemas for objects about other players are strict, so an extra field (an email) fails too. Change a payload → change its schema first.
- Score = word length
- Ratings: Elo with K = 32 (`backend/src/elo.ts`), draws included: a draw moves the lower-rated player up and the higher-rated one down by the same amount (nothing between equal ratings). The pre-game preview and the real result use the same function, so they always agree.
- Game ends when grid is full
- Turn timer: 90 seconds, auto-switches on timeout. The game stores when the turn ends (`turnEndsAt`); `TimerManager` only runs the countdown, and is rebuilt from `turnEndsAt` when a game is loaded

## Deploys and restarts (handoff 19)
- **Saved to MongoDB**: running games (`Game`, `backend/src/GameStore.ts`) and guests (`Guest`, `GuestManager`). Both are write-through caches: handlers read memory and every change is saved (game: created, ready, each move, turn expiry, chat; one write per event, queued per game so writes can't overtake each other).
- **Loaded lazily, never at start-up**: a game missing from memory is loaded in the socket handshake (by player id, before the connection is accepted, so `user-connected` stays synchronous), in `GET /api/getCurrentGameState`, and in each game handler before "game not found". A game held in memory is used without any `await` (`gameOfPlayer` returns it synchronously), so events are handled in the order they arrive. Turns that ran out while no instance held the game are applied on load (`resumeGame`), so a deploy can't freeze a game or skip a forfeit. `user-connected` sends a player in a running game the current board and the time left.
- **Cleanup**: a game's document is deleted the moment it ends (full board, quit, forfeit, cancelled pre-game); the TTL index on `expiresAt` (a day ahead on every save) catches the ones nobody finished. No game history is kept.
- **In memory on purpose** (short-lived; players re-invite or re-queue after a restart): online users (rebuilt as sockets reconnect), invites, rematch offers, the matchmaking queue, disconnect grace timers. Don't "fix" this by saving them. The app clears its invite and search state on every (re)connect and takes back what the server re-sends.
- **Shutdown**: on SIGTERM (Render: sent ~60 s after the new instance takes the traffic, SIGKILL 30 s later) or SIGINT, `WebSocketManager.shutdown` stops new connections, stops the timers, waits for queued writes, saves and releases every game (nothing ends), then closes the sockets without a disconnect packet, so clients reconnect by themselves (to the new instance). Then MongoDB closes; a 10 s limit (`shutdown.ts`) forces the exit.
- **Known gap**: during Render's overlap minute a player who reloads lands on the new instance and loads the game while the opponent is still on the old one, so both instances act on it until the old one shuts down. Running several instances is not a goal; it would need the game to live in one place only (or a lock). Also: an event for a player whose socket hasn't re-registered yet (Socket.io sends the events it buffered while disconnected *before* the app's `user-connected`) reaches nobody. Board updates are covered by the resend on `user-connected`.
- **Reconnects and results**: a move made while the socket was down counts (`submit-word` checks the turn by the token's player, not the socket id). Each player's last `game-ended` is kept in memory for 10 minutes (`sendGameEnded`, `RESULT_KEPT_MS`) and sent once more on `user-connected` to a player not in a game, so a result sent while they were reconnecting isn't lost; it's dropped when they start a new game. `game-ended` carries the `gameId`, and the app takes it only for the game on its screen, so a duplicate is harmless.

## Socket Events
**Client → Server**: 
- `user-connected` - Register user when socket connects
- `send-invite` - Send game invitation to another user  
- `accept-invite` - Accept received game invitation
- `player-ready` - Mark player as ready in pre-game
- `submit-word` - Submit word during gameplay
- `cancel-pre-game` - Cancel game before it starts
- `quit-game` - Quit active game
- `send-chat-message` - Chat during the game (after it ends the chat is read-only: the app shows the messages until the lobby, the server has no game to send them to)
- `offer-rematch` - From the result screen: ask for, or accept, a rematch of `gameId` (`backend/src/RematchManager.ts`, in memory). Once both players have, `createPreGame` runs with the last game's player 2 moving first
- `leave-finished-game` - Left the result screen for the lobby: withdraws the rematch (also on logout, the disconnect timeout, or a new game)
- `user-logout` - Clean disconnect on logout
- Each event acts as the token-verified user (`socket.data.userId`); ids in the payload are never trusted (see Authentication)

**Server → Client**:
- `receive-invite` - Notify user of incoming invitation
- `sent-invites` - Restore sent invites on reconnect
- `online-users-update` - Updated list of available players
- `player-entered-game` - Clean up invite states when player joins game
- `pre-game` - Transition to pre-game lobby
- `opponent-ready` - Notify when opponent marks ready
- `pre-game-cancelled` - Return to lobby when pre-game cancelled
- `game-start` - Begin actual gameplay
- `game-state-update` - Updated game grid and scores after moves
- `timer-start` - Start/restart turn timer
- `turn-expired` - Turn timeout, switch to other player
- `game-ended` - Final game result (win/lose/draw), with the `gameId`; sent again on `user-connected` if the player may have missed it
- `game-quit` - Opponent quit, return to lobby
- `rematch-offered` - The opponent asked for a rematch of `gameId` (sent again on `user-connected`)
- `rematch-unavailable` - No rematch of `gameId`: the opponent left, went offline or started another game
- `submit-word-failure` - Word validation error with reason
- `accept-invite-failure` - Error processing invite acceptance

## Authentication (token-based)
Auth is **JWT token-based** (migrated off cookie sessions). Flow:
- **Access token**: short-lived JWT (default 15m), sent as `Authorization: Bearer <token>`. Held in memory on the client (never localStorage).
- **Refresh token**: long-lived (default 30d), opaque, stored **hashed** in the `RefreshToken` collection (revocable). Rotated on every refresh with **reuse detection** (replaying a rotated token revokes the whole token family).
  - **Web**: only an httpOnly cookie (`SameSite=Strict`, `Path=/auth`, `Secure` in production; `backend/src/auth/refreshCookie.ts`), never in the JSON body and never in localStorage: no script on the page can read it. The app sends it with `credentials: "include"`. Production web is same-origin (the backend serves the export); dev (:8081 → :4000) is the same site, so the cookie works there too.
  - **Native** (no cookies): requests send `X-Client: native`, get the refresh token in the body, keep it in secure-store and send it back in the body. The k6 load scripts do the same.
  - `/auth/refresh` and `/auth/logout` refuse a request whose `Origin` is neither the page's own nor allowed (`backend/src/origins.ts`): CSRF.
- **Guests**: `POST /auth/guest` creates a guest with a server-chosen id and gives them the same token pair as a user (`guest: true` in the access token), but the refresh cookie is a **session cookie** (no expiry; native keeps the guest's refresh token in memory only). `/auth/refresh` resumes a guest while their record exists and answers `{ accessToken, guestId }`; `/auth/logout` ends a guest (all sessions revoked, record deleted). No route signs a token for a client-chosen id.
- **Sockets**: authenticated via a Socket.io handshake middleware (`socket.handshake.auth.token`), which **refuses** a connection without a valid user or guest token and puts the verified id on `socket.data.userId`. Client passes the token via `io(url, { auth: { token } })`; `SocketProvider` retries a refused handshake with backoff (refreshing the access token first), since Socket.io doesn't retry those by itself.
- **The actor comes from the token, never from the payload.** Every socket handler gets the acting player from `actorOf(socket)` / `actorClaiming(socket, claimedId, event)` (`backend/src/socketActor.ts`). An id field in a payload (`userId`, `playerId`, `senderId`, `fromUserId`, `toUserId` on accept) may only repeat the actor's own id; anything else rejects the event. Game events also require the actor to be a player of `games[gameId]`; an invite can only be sent/cancelled by its sender and accepted by its recipient. Tests: `backend/src/__tests__/WebSocketManager/security.test.ts`.
- Backend token logic lives in `backend/src/auth/` (`tokens.ts`, `refreshTokenService.ts`); the guard is `requireAuth` in `middleware/auth.ts`. The app uses `mobile/src/api/client.ts` (`apiFetch` attaches the Bearer header and silently refreshes on 401).
- **`req.user` casts**: `req.user` is cast `(req.user as any)._id`. The reason (ts-node ignored `declare global` augmentation of `Express.User`) is gone with ts-node; removing the casts is separate cleanup, so leave them for now.

## Production Environment Variables
- `MONGODB_URI`: MongoDB Atlas connection string
- `JWT_ACCESS_SECRET`: signing secret for access tokens (falls back to `SESSION_SECRET` in dev)
- `JWT_REFRESH_SECRET`: signing secret for refresh-token-related ops (falls back to `SESSION_SECRET` in dev)
- `ACCESS_TTL`: access token lifetime (default `15m`)
- `REFRESH_TTL_DAYS`: refresh token lifetime in days (default `30`)
- `SESSION_SECRET`: legacy; still used as the JWT secret fallback in dev
- `FRONTEND_URL`: Frontend origin for CORS
- `NODE_ENV=production`: Enables secure/sameSite=none cookie settings for the refresh cookie

## API Endpoints

### Authentication
- `POST /register` - Register new user (email, password, userName); returns `{ user, accessToken }` and sets the refresh cookie (`refreshToken` in the body too with `X-Client: native`)
- `POST /register-guest` - Convert the guest to a registered user (email, password, userName, `keepStats`); returns tokens like `/register`. Send the guest's access token as `Authorization: Bearer`: it proves the guest (guest ids are public). Stats come from the server's record; the guest then ends and leaves the online list at once (`dropEndedGuest`)
- `POST /login` - Login with email/password; same response as `/register`
- `POST /auth/refresh` - Rotate refresh token (cookie, or body for native) → new access token (and the new refresh token in the body for native)
- `POST /auth/logout` - Revoke refresh token + clear cookie (canonical logout)
- `POST /auth/guest` - Start a new guest: `{ guestId, accessToken }` + session refresh cookie
- `GET /api/isAuthenticated` - Check if the Bearer token is valid
- `GET /api/currentUserData` - Get current user's data (requires Bearer token); guests get their server stats with `guest: true`

### Game
- `GET /api/getOnlineUsers` - Get list of available online users (requires auth)
- `GET /api/getCurrentGameState` - Get user's current game state (requires auth)

## Development Commands
- Backend: `npm run dev` (`tsx src/server.ts`; tsx strips types without checking them: `npm run build` is the type check). `npm run dev:watch` restarts it on every file change
- App (web): `npm run dev:mobile-web` from the root (Expo dev server)
- Seed words database: `npx tsx dbscript.ts`
- Seed test users: `npx tsx seedUsers.ts`
- Test accounts (from `seedUsers.ts`): john@test.com, jane@test.com (password123), test@test.com (test123)
- Backend unit tests: `cd backend && npm test` (also `test:unit`, `test:contracts`, `test:watch`, `test:coverage`; CI runs contracts and unit tests as separate steps). Jest + ts-jest, fully mocked — **no DB or server needed**. Coverage gate: `coverageThreshold` in `backend/jest.config.js` (enforced on CI's unit step and by `test:coverage`; add tests rather than lowering it); CI shows a coverage table on the run page and uploads the HTML report, no external coverage service. Tests in `backend/src/__tests__/` (including the contract tests in `contracts/`); full details in [`backend/src/__tests__/README.md`](backend/src/__tests__/README.md).
- TypeScript: 6.0 in all three packages (root, `mobile/`, `backend/`). Backend `tsconfig.json` sets `types: ["node"]` and `strict: false` explicitly (TS 6 defaults are `[]` and `true`); `@types/node` is in `dependencies` because the deploy build installs no devDependencies. ts-jest uses `src/__tests__/tsconfig.json` (adds `jest`, `passport`).
- App unit tests: `cd mobile && npm test` (Jest + jest-expo, ~1 s; also `test:watch`, `test:coverage`). Targeted tests for logic e2e can't pin down: the auth client (`src/api/client.ts`: single-flight refresh, web and native paths), board selection/validation (`src/game/selection.ts`), the game state reducer (`src/game/game-state.ts`: what each server event, restore and tap does; `GameProvider` dispatches to it), player mapping. No component tests (owner's decision). Tests next to the code in `src/**/__tests__/`; coverage gate on those files only (`mobile/jest.config.js`). Runs in CI (`.github/workflows/app-tests.yml`). Patterns and what belongs here vs e2e: `mobile/README.md`, "Unit tests".
- App lint: `cd mobile && npm run lint` (tsc + eslint-config-expo with the React Compiler rules, zero warnings; runs in CI).
- E2E lint: `npm run lint:e2e` (tsc + ESLint with eslint-plugin-playwright; runs in CI).
- E2E tests: `npm run test:e2e` (also `:headed`, `:ui`, `:debug`). **Self-contained** — Playwright's `webServer` boots an isolated stack (Expo web export + in-memory MongoDB seeded from `e2e/data` + backend on :4100 with `ENABLE_TEST_ROUTES=true`); nothing to start by hand, dev DB untouched. `npm run e2e:stack` keeps one running for fast reruns. Projects: desktop Chromium/Firefox/WebKit (wide layout) + Pixel 7/iPhone 14 (phone layout, `@smoke`/`@phone`/`@visual` tests only). Screenshot baselines (`e2e/specs/visual.spec.ts`) only run in Docker/CI: `npm run test:e2e:visual` (`:update` to re-render). axe-core a11y checks in `e2e/specs/a11y.spec.ts`. **After adding, renaming or removing a test or `test.step`, run `npm run test:e2e:desc` and commit `e2e/parsed_e2e_description.md` with the spec**: CI fails on a stale file before any test runs. Runs in CI via `.github/workflows/e2e.yml`. Full setup, structure, and helpers in [`e2e/README.md`](e2e/README.md).
- CI: one pipeline per push/PR, `.github/workflows/ci.yml` (`CI`): the backend (`test.yml`) and app (`app-tests.yml`) unit test jobs run in parallel, then e2e (`e2e.yml`) only if both pass. The three files are reusable workflows (`workflow_call`) and don't trigger on their own; `e2e.yml` can also be run by hand (`workflow_dispatch`).
- **Never push a docs-only commit** (only `*.md`/docs changed) unless told to: every push runs the full CI pipeline. Commit it locally; it goes out with the next code push.
- Bugs found by a slower layer (load test, e2e) that a unit test could show get a regression test at the lowest layer, checked to fail without the fix; see "When a load test finds a logic bug" in `load/README.md`.
- Load tests: `load/` (own package; k6 binary in `~/.local/bin` for HTTP, Artillery + socket.io-client for sockets). `cd load && npm run stack` boots an isolated stack on :4200, then `npm run k6:smoke|k6:load|k6:stress-login|art:match|art:lobby`. Local targets only; scripts cap VUs/rates for this machine. Setup, concepts and findings in [`load/README.md`](load/README.md).

## Resource Rules (dev machine has 14 GB RAM; running out freezes it)
- **E2E: Chromium only by default**, same as CI: `npx playwright test --project=chromium --project=mobile-chrome` (add a file or `--grep` to narrow further). Run the full five-project matrix (Firefox, WebKit, iPhone) only when the user asks for it, or when the change is browser-specific, and then always with `npm run test:e2e:all` (one worker: one browser at a time, projects run one after another). Never run the full matrix with the default 2 workers.
- Don't start an e2e run if another one is already going (check `pgrep -f "playwright test"` first). Another Claude session may be running one.
- **Clean up what you start.** When you're done with a dev server, test stack, or watcher (`next dev`, `expo start`/Metro, `tsx src/server.ts` / `tsx watch src/server.ts`, `npm run e2e:stack`, `jest --watch`, `tsc --watch`), stop it before ending your turn, unless the user asked you to keep it running. After an interrupted or failed e2e run, check for leftovers and kill them: `pgrep -af "playwright|ms-playwright|mongod-x64|start-stack|dist/src/server.js"`.
- Run long-lived servers in the background only when needed, and don't start a second copy of one that's already running.

## Recent Changes
- Added registration system for new users and guest account conversion
- Guest rating changes now calculated and displayed correctly
- Fixed MongoDB ObjectId casting errors with guest IDs
- "Sign up to save progress" banner only shows in lobby (not during games)
- Guest stats preserved when converting to registered account