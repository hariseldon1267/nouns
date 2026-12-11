# Wordy

A real-time multiplayer word game. Two players share a 5×5 grid seeded with a random
five-letter word in the middle row, and take turns placing a letter and tracing a word
through adjacent cells. Longer words score more; the game ends when the grid is full.

**Live demo:** https://nouns-o6rq.onrender.com/ (hosted on Render's free tier, so the first
load can take ~30 seconds while the server wakes up)

## Features

- **Real-time multiplayer** over Socket.io: invites, matchmaking, a ready-up lobby,
  in-game chat, and reconnecting to a game in progress
- **Turn timer** (90 s) enforced on the server, with automatic turn hand-off on timeout
- **Server-side word validation** against a 41,000-word dictionary (no repeats, no reusing
  the starting word), with word definitions shown after each move
- **Elo ratings** for registered players and guests
- **Play as a guest** with no sign-up; guest progress carries over on registration
- **One codebase for phone and web**: Expo / React Native app that also ships to the
  browser, with a responsive layout for laptop screens

## Tech stack

| Layer    | Tech |
|----------|------|
| Client   | Expo, React Native, Expo Router, React Native Web, TypeScript |
| Server   | Node.js, Express, Socket.io, TypeScript |
| Data     | MongoDB Atlas, Mongoose |
| Auth     | JWT access tokens + rotating refresh tokens with reuse detection; signed guest tokens; authenticated socket handshake |
| Testing  | Jest (backend unit tests), Playwright (end-to-end) |
| Hosting  | Render, behind Cloudflare |

## Architecture

```
mobile/     Expo app (iOS, Android, web): the current client
backend/    Express + Socket.io server; also serves the exported web build
  src/WebSocketManager.ts   game events and turn logic
  src/MatchmakingManager.ts, InviteManager.ts, TimerManager.ts, GuestManager.ts
  src/auth/                 token issuing, refresh rotation, revocation
frontend/   original Next.js client (legacy, kept for reference)
e2e/        Playwright tests covering full two-player game flows
```

The server is authoritative: clients send intents (`submit-word`, `player-ready`, …) and
the server validates them, updates game state, and broadcasts the result to both players.
Socket connections are authenticated during the handshake, so a client can't act as
another player.

### Authentication

- Short-lived access tokens (15 min) are kept in memory on the client and sent as
  `Authorization: Bearer` headers and in the socket handshake.
- Refresh tokens are long-lived and opaque, stored **hashed** in MongoDB, and rotated on
  every use. Replaying an already-rotated token revokes the whole token family.
- Web clients get the refresh token as an httpOnly cookie; native clients get it in the
  response body and keep it in the device's secure storage.

## Running locally

Prerequisites: Node.js 18+, and MongoDB (local or Docker).

```bash
# MongoDB
docker run -d -p 27017:27017 --name mongodb-wordy mongo:latest

# Backend
cd backend
npm install
cat > .env <<'EOF'
MONGODB_URI=mongodb://localhost:27017/mygame
SESSION_SECRET=local-dev-secret-change-this
FRONTEND_URL=http://localhost:8081
NODE_ENV=development
PORT=4000
EOF
npx ts-node dbscript.ts        # seed the dictionary
npx ts-node seedUsers.ts       # optional: test accounts
npm run dev

# Client (in another terminal)
cd mobile
npm install
npm run web                    # or: npx expo start, for iOS/Android
```

See [LOCAL_SETUP.md](LOCAL_SETUP.md) and [SEEDING.md](SEEDING.md) for more detail.

## Tests

```bash
cd backend && npm test   # Jest unit tests, fully mocked, no database needed
npm run test:e2e         # Playwright; start the backend and client first
```

## Game rules

See [GAME_RULES.md](GAME_RULES.md).
