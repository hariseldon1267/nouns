# Backend Unit Tests (Jest)

Unit tests for the Wordy backend. These are **pure, isolated unit tests** — they
mock Mongoose models, the in-memory game `state`, and `TimerManager`, so there is
**no MongoDB, no HTTP server, and no network required**. Just run them.

> For agents: this file is the source of truth for *how to run* the backend
> tests — you shouldn't need to scan the test code just to run them.

## Running

All scripts live in `backend/package.json`. Run from the `backend/` directory:

```bash
cd backend
npm test                # run the whole suite once
npm run test:contracts  # only the contract tests (contracts/); a CI step of its own
npm run test:unit       # everything else; the other CI step
npm run test:watch      # jest --watch (re-run on change)
npm run test:coverage   # jest --coverage, with the coverage gate (below)
```

No servers, no DB seeding, no env vars needed — everything external is mocked.

Pass-through flags (everything after `--` goes to `jest`):

```bash
npm test -- WebSocketManager/gameEnd          # one suite (path substring match)
npm test -- -t "Elo"                          # tests whose name matches
npm test -- src/__tests__/utils.test.ts       # a single file
npm test -- --watch -t "guest"                # watch a subset
```

## Config (`backend/jest.config.js`)

- Preset: **ts-jest** (`createDefaultPreset`) — TypeScript runs directly, no build step.
- `testEnvironment: "node"`.
- `testPathIgnorePatterns: ["/node_modules/", "/dist/"]` — only `src/` tests run
  (the compiled copies under `dist/` are ignored, so a stale `dist/` won't cause
  duplicate runs).
- No `setupFiles` / `globalSetup` — each test file is self-contained.
- `collectCoverageFrom`: every file under `src/` and `models/` (minus the tests
  and `.d.ts`), so a file no test imports counts as 0% instead of being left
  out. One-off scripts (`dbscript.ts`, `seedUsers.ts`, `migrations/`,
  `scripts/`) aren't counted.
- `coverageThreshold.global`: the coverage gate (see below).

## Coverage gate

`coverageThreshold` in `jest.config.js` makes every `--coverage` run fail if
statements / branches / functions / lines drop below it. The numbers sit 1–2
points under the unit run's coverage when the gate was added (2026-12-22:
56.5 / 53.1 / 55.5 / 57.1), so normal refactors don't trip it.

- **Locally**: `npm run test:coverage` runs the whole suite against the gate.
  The HTML report is at `coverage/lcov-report/index.html`.
- **CI** (`.github/workflows/test.yml`): the contract tests run without
  coverage (on their own they cover ~30%, far below the gate); the unit step
  runs with coverage and is the gate. Every test still runs once. A table of
  the totals goes on the run's summary page (`scripts/coverage-summary.js`),
  and the HTML report is uploaded as the `backend-coverage` artifact (kept 14
  days).
- **When the gate fails**: add tests for the code you changed. Don't lower the
  numbers, unless tested code was deleted. When coverage has clearly gone up,
  raise them.

## Structure

```
src/__tests__/
├── registerGuest.test.ts           # POST /register-guest: guest proven by token, stats from the server record, guest ends
├── refreshCookie.test.ts           # web refresh cookie (httpOnly/Strict//auth), native body token, CSRF origin check, guest routes
├── securityHeaders.test.ts         # CSP built from the export's inline-script hashes; headers on responses
├── refreshTokenService.test.ts     # rotation asks who the owner is; an ended guest gets every session revoked
├── helpers/
│   ├── fakeGuestModel.ts           # in-memory Guest model for suites that run GuestManager (not a test)
│   └── fakeGameModel.ts            # in-memory Game model for suites that run GameStore (every WebSocketManager suite)
├── GameStore.test.ts               # game saves can't overtake each other; an ended game isn't loaded back; release; closed
├── elo.test.ts                     # Elo maths (src/elo.ts): draws, rounding, preview equals result
├── utils.test.ts                   # legacy Elo wrappers (calculateEloExpectedScore, calculateNewEloRatings)
├── contracts/
│   └── serverPayloads.test.ts      # every server → client payload matches src/contracts/payloads.ts
└── WebSocketManager/
    ├── connection.test.ts          # connect/reconnect/disconnect/logout, online-users list
    ├── inviteFlow.test.ts          # send/accept invite, create game, cancel pre-game
    ├── gameFlow.test.ts            # player-ready → game start, submit-word validation/scoring/turns
    ├── gameEnd.test.ts             # board-full + quit, winner detection, Elo + stats updates
    ├── guestStats.test.ts          # GuestManager (create/load/save/remove, TTL expiry, sweep) + client rating ignored
    ├── privacy.test.ts             # no other player's email in any payload
    ├── survivesDeploy.test.ts      # games saved on every change, loaded after a deploy (handshake/REST/handler), missed turns applied, deleted on end, shutdown saves; signal wiring
    └── security.test.ts            # handshake refuses bad tokens; spoofed payload ids change nothing; events sent back to back see each other
```

~290 tests total. Each `WebSocketManager/*` file opens with a doc-comment
explaining its purpose and which methods it covers — read that header first.

## How the WebSocketManager tests are written

Every `WebSocketManager/*` suite follows the same pattern:

```ts
import WebSocketManager from '../../WebSocketManager';
import User from '../../../models/User';

jest.mock('../../../models/User');     // Mongoose models → mocked
jest.mock('../../../models/Word');
jest.mock('../../TimerManager');       // timers → mocked (no real 90s waits)
// Guest and Game: in-memory fakes, so GuestManager and GameStore run for real.
// Every suite that builds a WebSocketManager needs the Game one (it saves games).
jest.mock('../../../models/Guest', () => require('../helpers/fakeGuestModel').fakeGuestModule);
jest.mock('../../../models/Game', () => require('../helpers/fakeGameModel').fakeGameModule);
jest.mock('../../state', () => ({ onlineUsers: new Map(), games: {} }));

const mockUser = User as jest.Mocked<typeof User>;

beforeEach(() => {
  onlineUsers.clear();
  Object.keys(games).forEach(k => delete games[k]);
  jest.clearAllMocks();
  // re-stub Mongoose chains, e.g. User.find().lean()
  mockUser.find = jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) });
});
```

Key points when adding/editing tests:
- **Sockets are hand-rolled mocks** (`createMockSocket(socketId, userId)` →
  `{ id, emit: jest.fn(), data: { userId } }`), not a real Socket.io connection.
  `data.userId` stands for what the handshake verified from the token: handlers
  act as that user and reject a payload id that names anyone else, so a socket
  without it does nothing. Assert on `socket.emit` calls to check what the
  server sends to clients. `security.test.ts` instead sends events through the
  real listeners `setupEvents` registers on a socket.
- **Shared state is the module `state` (`onlineUsers` map + `games` object)** — it's
  mocked to fresh empty collections and reset in `beforeEach`. Mutate/inspect it
  directly to set up and verify scenarios.
- **Mongoose calls are chained mocks** — when the code under test does
  `User.find().lean()` or `User.findById()...`, re-stub the whole chain in the test.
- `utils.test.ts` needs none of this — it tests pure functions directly.
- **Don't pre-fill state that the code under test should create.** Most suites
  put users in `onlineUsers` by hand to stay short, which hides ordering bugs: a
  handler that puts users online too late still passes. To test ordering, go
  through the real handshake and listeners and send events *without awaiting
  between them*, as a fast client does ("events sent back to back" in
  `security.test.ts`). A bug found by a load test or e2e that a unit test could
  have shown gets such a test, checked to fail without the fix (see
  "When a load test finds a logic bug" in `load/README.md`).

## Conventions

- New backend tests go in `src/__tests__/` mirroring the source layout
  (e.g. tests for `src/Foo.ts` → `src/__tests__/Foo.test.ts`).
- Don't add tests under `dist/` — those are build output and Jest ignores them.
- Keep tests DB-free: mock the model, don't connect to MongoDB.
- A new or changed server → client payload: update its schema in
  `src/contracts/payloads.ts`. The contract suite fails on any emitted event it
  has no schema for, so a new event has to be added to its `SCHEMAS` map.
