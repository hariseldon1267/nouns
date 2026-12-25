// Custom Artillery steps for the Socket.io scenarios.
//
// Why not Artillery's built-in `engine: socketio` + YAML `emit/response`?
//   1. It opens the socket before the first step, so each virtual user's auth
//      token would have to come from a CSV. But locally Artillery runs one
//      worker thread per CPU core, and every worker reads the CSV from row 0:
//      several VUs end up with the same identity (the server then pairs a
//      player with itself, "already in queue", etc.).
//   2. A YAML `response:` only completes early if the payload *equals* an
//      expected value. Ours carry a fresh gameId, so every wait ran into the
//      timeout.
// So each step here is a plain function using the real socket.io-client, just
// like the app does. Artillery still handles arrival rates, think time and
// reporting; these functions add custom metrics (`events.emit("histogram", ...)`)
// that show up in the summary next to the built-in ones.
//
// Function steps get (context, events) and may be async. `context.vars` holds
// per-VU variables; `context.vars.$uuid` is unique per VU across all workers.

const { io } = require("socket.io-client")

const EVENT_TIMEOUT_MS = 15_000

// Resolve when `event` arrives on `socket`, or reject after a timeout.
function waitFor(socket, event, timeoutMs = EVENT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent)
      reject(new Error(`timeout waiting for ${event}`))
    }, timeoutMs)
    function onEvent(payload) {
      clearTimeout(timer)
      resolve(payload)
    }
    socket.once(event, onEvent)
  })
}

// Start a guest (the server picks the id), open an authenticated socket,
// announce ourselves. `X-Client: native` because, like the phone app, a VU has
// no cookies; the access token lasts 15 minutes, longer than any scenario.
async function connectAsGuest(context, events) {
  const target = context.vars.target

  const res = await fetch(`${target}/auth/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Client": "native" },
    body: "{}"
  })
  if (!res.ok) throw new Error(`auth/guest ${res.status}`)
  const { guestId, accessToken: token } = await res.json()
  context.vars.guestId = guestId

  const started = Date.now()
  const socket = io(target, {
    auth: { token },
    transports: ["websocket"], // the app's transport; skips HTTP long-polling
    reconnection: false, // a load-test VU that drops should count as a failure, not retry quietly
    forceNew: true // one connection per VU (by default the client shares one per URL)
  })
  context.socket = socket

  // Count every message the server pushes to us: shows the broadcast fan-out.
  socket.onAny(() => events.emit("counter", "socket.messages_received", 1))

  await Promise.race([
    waitFor(socket, "connect"),
    waitFor(socket, "connect_error").then((err) => {
      throw err
    })
  ])
  events.emit("histogram", "socket.connect_time", Date.now() - started)

  socket.emit("user-connected")
  events.emit("counter", "socket.connected", 1)
}

// Queue for a match; resolves when the server pairs us (pre-game).
async function findMatch(context, events) {
  const { socket } = context
  const started = Date.now()
  const preGame = waitFor(socket, "pre-game")
  socket.emit("find-match", { userId: context.vars.guestId })
  const payload = await preGame
  context.vars.gameId = payload.gameId
  events.emit("histogram", "match.wait_for_opponent", Date.now() - started)
}

// Mark ready; resolves when both players are ready (game-start).
async function readyUp(context, events) {
  const { socket } = context
  const started = Date.now()
  const gameStart = waitFor(socket, "game-start")
  socket.emit("player-ready", { gameId: context.vars.gameId, playerId: context.vars.guestId })
  await gameStart
  events.emit("histogram", "match.wait_for_game_start", Date.now() - started)
  events.emit("counter", "match.games_started", 1)
}

// Both players quit: the first forfeits and the game ends for both, the
// second one's quit finds the game already gone (the server ignores it).
async function quitGame(context) {
  context.socket.emit("quit-game", { gameId: context.vars.gameId, playerId: context.vars.guestId })
}

async function disconnect(context) {
  context.socket?.disconnect()
}

module.exports = { connectAsGuest, findMatch, readyUp, quitGame, disconnect }
