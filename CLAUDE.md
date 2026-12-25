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
│   ├── WebSocketManager.ts - Socket.io event handling and game logic
│   ├── passportConfig.js - Authentication strategy
│   └── utils.ts - Helper functions (random word selection)
├── models/
│   ├── User.js - User schema
│   ├── Word.js - Word dictionary schema
│   └── Game.js - Game state schema
└── dbscript.ts - Database seeding script (41,492 words)

mobile/
└── src/
    ├── app/ - Expo Router screens (lobby `index.tsx`, `game.tsx`, auth, admin)
    ├── game/game-context.tsx - game state and socket handling
    └── auth/auth-context.tsx - session bootstrap, login, guests
```

## Current Status

### ✅ Completed Features
1. **Authentication System**
   - Fixed middleware order (passport before routes)
   - Production session config with MongoDB store and proxy support
   - Proper cookie handling for Render/Cloudflare deployment
   - Guest player system with localStorage-based stats tracking
   - Registration page (`/register`) for new users and guest conversion

2. **Guest Player System**
   - Play without registration, stats stored in localStorage
   - Guest stats: rating, wins, losses, draws
   - Convert to registered account with `/register-guest` endpoint
   - Guest progress preserved when registering
   - Guest logout keeps the guest record (it is their stats) but sets a `guestLoggedOut` flag, so start-up shows the login screen; "Play as guest" resumes the same guest. The server keeps the guest's record on logout too (dropped after 24h idle), since sign-up verifies stats against it
   - Guest rating changes calculated and updated after games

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
- Errors: `backend/src/errorHandler.ts` is the last middleware and turns every error (malformed JSON, a throwing async handler) into a JSON reply; route handlers guard `req.body ?? {}` (Express 5 leaves it undefined without a JSON body).
- Privacy: anything sent about *another* player goes through the allow-lists in `backend/src/publicPayloads.ts` (`toPublicGame`, `toPublicOnlineUser`): names, never emails. Only a player's own email reaches their client (`/api/currentUserData`) and the admin page.
- Contract: the shape of every server → client payload (socket events and `GET /api/getCurrentGameState`) is a zod schema in `backend/src/contracts/payloads.ts`. Backend builders are typed with the inferred types; the app imports them with `import type ... from "@contracts/payloads"` (tsconfig path; its `zod` resolves to the app's own copy), so a dropped or renamed field fails `tsc` on both sides. Runtime imports of `@contracts` from the app are a lint error (the schemas are backend code). `backend/src/__tests__/contracts/` drives a whole game and checks every emit against its schema; schemas for objects about other players are strict, so an extra field (an email) fails too. Change a payload → change its schema first.
- Score = word length
- Ratings: Elo with K = 32 (`backend/src/elo.ts`), draws included: a draw moves the lower-rated player up and the higher-rated one down by the same amount (nothing between equal ratings). The pre-game preview and the real result use the same function, so they always agree.
- Game ends when grid is full
- Turn timer: 90 seconds, auto-switches on timeout

## Socket Events
**Client → Server**: 
- `user-connected` - Register user when socket connects
- `send-invite` - Send game invitation to another user  
- `accept-invite` - Accept received game invitation
- `player-ready` - Mark player as ready in pre-game
- `submit-word` - Submit word during gameplay
- `cancel-pre-game` - Cancel game before it starts
- `quit-game` - Quit active game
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
- `game-ended` - Final game result (win/lose/draw)
- `game-quit` - Opponent quit, return to lobby
- `submit-word-failure` - Word validation error with reason
- `accept-invite-failure` - Error processing invite acceptance

## Authentication (token-based)
Auth is **JWT token-based** (migrated off cookie sessions). Flow:
- **Access token**: short-lived JWT (default 15m), sent as `Authorization: Bearer <token>`. Held in memory on the client (never localStorage).
- **Refresh token**: long-lived (default 30d), opaque, stored **hashed** in the `RefreshToken` collection (revocable). Rotated on every refresh with **reuse detection** (replaying a rotated token revokes the whole token family).
  - **Web**: only an httpOnly cookie (`SameSite=Strict`, `Path=/auth`, `Secure` in production; `backend/src/auth/refreshCookie.ts`), never in the JSON body and never in localStorage: no script on the page can read it. The app sends it with `credentials: "include"`. Production web is same-origin (the backend serves the export); dev (:8081 → :4000) is the same site, so the cookie works there too.
  - **Native** (no cookies): requests send `X-Client: native`, get the refresh token in the body, keep it in secure-store and send it back in the body. The k6 load scripts do the same.
  - `/auth/refresh` and `/auth/logout` refuse a request whose `Origin` is neither the page's own nor allowed (`backend/src/origins.ts`): CSRF.
- **Guests**: get a signed guest token (`POST /auth/guest-token`) so the socket layer can verify them too.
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
- `POST /register-guest` - Convert guest to registered user (email, password, guestStats); returns tokens like `/register`. Send the guest token as `Authorization: Bearer`: stats are carried over only for the guest it proves (guest ids are public), and that guest id leaves the online list at once (`dropConvertedGuest`)
- `POST /login` - Login with email/password; same response as `/register`
- `POST /auth/refresh` - Rotate refresh token (cookie, or body for native) → new access token (and the new refresh token in the body for native)
- `POST /auth/logout` - Revoke refresh token + clear cookie (canonical logout)
- `POST /auth/guest-token` - Mint a guest token (`{ guestId }`) for socket auth
- `GET /api/isAuthenticated` - Check if the Bearer token is valid
- `GET /api/currentUserData` - Get current user's data (requires Bearer token)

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
- App lint: `cd mobile && npm run lint` (tsc + eslint-config-expo with the React Compiler rules, zero warnings; runs in CI).
- E2E lint: `npm run lint:e2e` (tsc + ESLint with eslint-plugin-playwright; runs in CI).
- E2E tests: `npm run test:e2e` (also `:headed`, `:ui`, `:debug`). **Self-contained** — Playwright's `webServer` boots an isolated stack (Expo web export + in-memory MongoDB seeded from `e2e/data` + backend on :4100 with `ENABLE_TEST_ROUTES=true`); nothing to start by hand, dev DB untouched. `npm run e2e:stack` keeps one running for fast reruns. Projects: desktop Chromium/Firefox/WebKit (wide layout) + Pixel 7/iPhone 14 (phone layout, `@smoke`/`@phone`/`@visual` tests only). Screenshot baselines (`e2e/specs/visual.spec.ts`) only run in Docker/CI: `npm run test:e2e:visual` (`:update` to re-render). axe-core a11y checks in `e2e/specs/a11y.spec.ts`. Runs in CI via `.github/workflows/e2e.yml`. Full setup, structure, and helpers in [`e2e/README.md`](e2e/README.md).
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