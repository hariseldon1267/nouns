# Load tests

Load tests for the Wordy backend, local only:

- **k6** for HTTP (auth and lobby endpoints)
- **Artillery** for Socket.io (lobby presence, matchmaking → game)

Both run against an isolated stack on **:4200**: in-memory MongoDB, test routes on, separate from e2e (:4100) and dev (:4000). Every script refuses non-localhost targets.

## Setup (once)

```bash
# k6 is a single Go binary, not an npm package:
curl -sSL https://github.com/grafana/k6/releases/download/v2.4.0/k6-v2.4.0-linux-amd64.tar.gz \
  | tar xz -C /tmp && cp /tmp/k6-v2.4.0-linux-amd64/k6 ~/.local/bin/
cd load && npm install        # Artillery + socket.io-client (~500 MB)
```

## Running

```bash
cd load
npm run stack                 # terminal 1: boots the stack, Ctrl+C to stop
npm run k6:smoke              # terminal 2: then any of these
npm run k6:load               #   -- -e PEAK=50 for more VUs (capped at 100)
npm run k6:stress-login       #   -- -e MAX_RATE=150 to cross the breaking point (capped at 150)
npm run art:match
npm run art:lobby
```

Run smoke first. If smoke fails, the load numbers mean nothing.

Before you start: `pgrep -af "start-stack|dist/src/server.js"` should show nothing. Stop the stack when you're done.

## Reports

Every run (via `run.mjs`, which the npm scripts call) saves two files to `load/reports/` (gitignored), named `<tool>-<test>[-<overrides>]-<YYYY-MM-DD_HHMMSS>`:

| Tool | `.html` (open in a browser) | `.json` |
|---|---|---|
| k6 | k6's web dashboard export: request rate, latency (avg/p90/p95/p99), VUs, errors over time, and a summary table | `--summary-export`: every metric's aggregates plus threshold pass/fail |
| Artillery | made by `artillery/report.mjs` (Artillery 2 dropped its `report` command for its cloud service): counter and timing tables, one chart per metric per 10 s period, each with a data table | the full Artillery log: `aggregate` (whole run) and `intermediate` (one block per 10 s period) |

What to look at:

- **k6 stress:** in *HTTP Performance overview*, the point where the request rate stops rising while p95 duration jumps. That's capacity. `dropped_iterations` in the summary counts the arrivals that couldn't be served.
- **k6 load:** p95/p99 should stay flat across the hold stage. A slow upward drift under constant load means something is piling up.
- **Artillery lobby:** compare `socket.connected` (flat at the peak) with `socket.messages_received` (keeps rising). That gap is the fan-out. Also check `socket.connect_time (p95)`.
- **Artillery match:** `vusers.failed` should be 0 in every period, and `match.wait_for_game_start (p95)` should stay flat.

Reports regenerate from the JSON: `node artillery/report.mjs reports/<run>.json`.

## Concepts (what each script teaches)

| Script | Test type | Model | What it answers |
|---|---|---|---|
| `k6/smoke.js` | smoke | 1 VU, 30 s | Do the scripts and the system work at all? Baseline latency. |
| `k6/load.js` | load | closed (`ramping-vus`) | At expected traffic, do we meet our targets? |
| `k6/stress-login.js` | stress | open (`ramping-arrival-rate`) | Where does it break, and how? |
| `artillery/matchmaking.yml` | load | open (arrival rate) | Does the socket game lifecycle hold up? |
| `artillery/lobby-presence.yml` | scalability | open (arrival rate) | How does the cost grow with concurrent users? |

- **VU (virtual user):** one simulated client looping a script.
- **Closed vs open model:**
  - Closed: N VUs, and each waits for its response before going on. Throughput drops when the server slows down, which hides overload.
  - Open: new arrivals per second no matter what, like real users. Overload shows up as growing latency and `dropped_iterations`.
- **Think time** (`sleep`/`think`): the pause between actions. Without it you're simulating a bot.
- **Percentiles, not averages:** p95 = 95% of requests were at least this fast. An average hides the slow tail.
- **Thresholds / ensure:** turn a run into pass/fail (non-zero exit code), so a load test can gate CI.
- **Little's law:** requests in flight = throughput × latency. It tells you how many VUs a target rate needs.
- **Saturation:** past capacity, throughput flattens and latency climbs. The extra time is queueing, not slower work.
- **Fan-out:** one event the server sends to many clients. When it's sent to everyone, total cost grows with the square of the user count.

## Results (2026-12-25, dev machine)

From the reports in `load/reports/` (the second round; the first, unrecorded round gave the same numbers within a few percent). Server memory and CPU came from sampling `ps` during the first round; they're not in the reports.

| Test | Report | Result |
|---|---|---|
| smoke | `k6-smoke-2026-12-25_035523` | 42 req, 0 failures, p95 4.7 ms |
| load, 30 VUs | `k6-load-2026-12-25_035608` | 6,185 req (~29 req/s), 0 failures, p95 2.5 ms, login p95 40.5 ms; server ~120 MB, ~3% CPU |
| stress-login, 80/s | `k6-stress-login-2026-12-25_035946` | 0 failures, p95 41 ms, flat. Below capacity. |
| stress-login, 150/s | `k6-stress-login-MAXRATE150-2026-12-25_040202` | **broke** (threshold failed): throughput capped at ~100/s from 04:03:20, p95 574 ms, 1,837 dropped iterations, still 0 errors |
| art:match, up to 10 arrivals/s | `art-match-2026-12-25_040424` | 880 players / 440 games, 0 failures; connect p95 2 ms, game-start p95 10 ms; **241k messages received** (~274 per player) |
| art:match after handoff 19 (games saved to MongoDB), 2026-12-26 | `art-match-2026-12-26_000345` vs `art-match-2026-12-25_225553` before | 880 players / 440 games, 0 failures both; connect p95 3 ms → 3 ms, game-start p95 10.1 → 7.9 ms, wait-for-opponent p95 67.4 → 67.4 ms: the extra writes (pre-game, each ready, delete on quit) and the handshake's game lookup don't show. No games left in the database afterwards. The scenario plays no moves, so the per-move write isn't measured here |
| art:lobby, ~150 online | `art-lobby-2026-12-25_040636` | 0 failures; new connections flat at 50 per 10 s while messages per 10 s rose 6.7k → 15k; connect p95 rose from ~2 ms to 15 ms as more players came online |

### Findings

1. **The login ceiling is about 100/s, set by bcrypt.**
   - Each login spends about 40 ms in `bcrypt.compare` (cost 10) on libuv's thread pool, which has 4 threads by default.
   - Capacity ≈ 4 / 0.04 s = 100/s, and the stress test hit 104/s.
   - Raising `UV_THREADPOOL_SIZE` (or adding more instances) moves the ceiling. Lowering the bcrypt cost would weaken password storage.
2. **Lobby broadcast is O(n²).**
   - Every connect or disconnect sends the whole online list to everyone online (`broadcastOnlineUsers`), and runs a Mongo query each time.
   - Fine at 150 users, but this is the first thing that falls over as the user count grows.
   - Fixes: debounce or batch the broadcasts, send diffs instead of the full list, or paginate the lobby.
3. **Logging on hot paths.**
   - Socket handlers use `console.log`, which bypasses `LOG_LEVEL`, so it can't be turned off.
   - The disconnect timeout logs the *entire* online-user list every time.
   - Under load that's a lot of synchronous stdout writes.
4. **Server memory grew from 119 MB to about 290 MB over the socket runs** and didn't come back down during the session.
   - Guests were kept in memory for 24 h by design then, so this may be expected. (Since handoff 18 guests live in MongoDB with a TTL, and the server only caches connected ones.)
   - A soak test (moderate load for 30+ min, watching memory) would tell retention apart from a leak.
5. **Client-supplied ids (security, found while writing the scenarios). Fixed (handoff 17).**
   - `find-match`, `player-ready` and `quit-game` used the `userId`/`playerId` from the payload instead of the token-verified `socket.data.userId`, so any client could make someone else quit their game.
   - Every handler now acts as `socket.data.userId` and the handshake refuses connections without a valid token. The scenarios still send their ids; they match their tokens, so the server accepts them.

6. **Events sent back to back (logic, not load). Fixed (handoff 18).**
   - `user-connected` awaited the guest's database record before putting the guest online. Artillery sends `find-match` right behind it, so the server matched a guest who wasn't online yet and the `pre-game` went nowhere: 840 of 880 VUs timed out.
   - It needs one client, not many: a scripted client is simply faster than a human click. The handshake now loads the record before the connection is accepted, and `security.test.ts` ("events sent back to back") reproduces the bug in milliseconds.

### When a load test finds a logic bug

A load test should confirm capacity; it shouldn't be the only test that catches a logic bug. When a run fails for a reason that doesn't depend on load (an ordering bug, a missing check, a wrong field), the fix isn't done until:

1. **A fast test reproduces it** at the lowest layer that can show it (usually a backend unit test; socket ordering goes in `backend/src/__tests__/WebSocketManager/security.test.ts`, which drives the real handshake and listeners).
2. **That test fails without the fix**: put the old code back for a moment and run it.
3. **The finding is written down here**, with an honest guess at whether real users can hit it (a race only a scripted client can trigger is not an outage).

Then rerun the load test to confirm the system still holds up.

## Tooling notes

- **k6 and Socket.io:**
  - k6 speaks raw WebSockets. Socket.io adds its own protocol on top (Engine.IO: `0` open, `40` connect, `42[...]` event, `2`/`3` ping/pong).
  - It works if you implement that framing by hand, which is why k6 is used for HTTP here.
- **Artillery locally runs one worker per CPU core (15 here, ~1.2 GB RAM in total).** Compare k6: about 55 MB for 30 VUs. Two side effects:
  - Each worker reads a CSV `payload` from row 0, so identities repeat across workers.
  - It's the heaviest part of a run on this machine.
- **The built-in Socket.io engine didn't fit this flow:**
  - Its YAML `response:` only completes early when the payload equals an expected value, so dynamic payloads (a fresh `gameId`) wait for the full timeout.
  - The scenarios use function steps instead (`artillery/socket-steps.cjs`, the real `socket.io-client`) and emit custom metrics.
