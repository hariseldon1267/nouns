# Wordy Game - Claude Context

> **Note**: Ask Claude to update this file when making significant changes to architecture, features, or deployment setup.

## Project Overview
Wordy is a multiplayer word game built with Express.js/TypeScript backend and Next.js frontend. Players take turns creating words on a 5x5 grid, starting with a random 5-letter word in the middle row.

## Architecture
- **Backend**: Express.js with TypeScript, Socket.io for real-time communication
- **Frontend**: Next.js with React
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

frontend/
└── pages/
    └── index.tsx - Main game component with all game logic
```

## Current Status

### ✅ Completed Features
1. **Authentication System**
   - Fixed middleware order (passport before routes)
   - Production session config with MongoDB store and proxy support
   - Proper cookie handling for Render/Cloudflare deployment

2. **Database Setup** 
   - Optimized word seeding with batch inserts (1000 words at a time)
   - All 41,492 dictionary words successfully populated

3. **Word Validation System**
   - Backend validates: word exists in DB, not already used, not starting word
   - Frontend shows error messages for failed validations
   - Error overlay doesn't cause layout shifts (fixed positioning)

4. **Game Flow**
   - Real-time multiplayer with Socket.io
   - Turn-based gameplay with 90-second timers
   - Score tracking and game end detection

### Key Technical Solutions
1. **Session Issues**: Added `proxy: true` and `saveUninitialized: true` for production
2. **Database Performance**: Batch inserts instead of individual operations
3. **User Feedback**: Non-intrusive error overlay for word validation failures

## Game Logic
- Players select adjacent cells to form words (minimum 2 letters)
- Words must be in dictionary and not previously used
- Score = word length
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

## Production Environment Variables
- `MONGODB_URI`: MongoDB Atlas connection string
- `SESSION_SECRET`: Session encryption key
- `FRONTEND_URL`: Frontend origin for CORS
- `NODE_ENV=production`: Enables production session store and cookie settings

## Development Commands
- Backend: `npm run dev` (likely ts-node or nodemon)
- Database seeding: `npx ts-node dbscript.ts`
- Test build/lint: Check package.json for specific commands

## Recent Changes
- Added word validation error display with fixed positioning overlay
- Error messages auto-dismiss after 3 seconds
- Handles 3 error types: "Word not found", "Word already used", "Can't use starting word"