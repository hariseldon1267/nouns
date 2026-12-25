import mongoose, { Schema } from "mongoose"

// A live game, from the accepted invite (pre-game) until it ends. Stored so a
// deploy or restart doesn't end running games (handoff 19): the server keeps
// its working copy in memory (`games` in src/state.ts) and saves every change
// here (src/GameStore.ts); a new instance loads a game when one of its players
// comes back.
//
// Cleanup: the document is deleted the moment the game ends (full board, quit,
// forfeit, cancelled pre-game); results live on in the players' ratings and
// W/L/D. The TTL index on `expiresAt` (pushed to a day ahead on every save) is
// the safety net for games nobody finished.

export interface StoredCell {
  row: number
  column: number
}

export interface StoredPlayer {
  id: string
  userName: string
  rating: number
  score: number
  selectedCells: unknown[]
  words: string[]
  isReady?: boolean
  country: string | null
}

export interface StoredChatMessage {
  senderId: string
  senderName: string
  message: string
  timestamp: number
}

export interface IGame {
  _id: string
  player1: StoredPlayer
  player2: StoredPlayer
  gameGrid: string[][]
  turn: string
  lastSubmittedWord: string
  lastSubmittedCells: StoredCell[]
  lastNewLetterCell: StoredCell | null
  status: string
  startingWord: string
  messages: StoredChatMessage[]
  wordDefinitions: Record<string, string>
  ratingChanges?: unknown
  // When the current turn runs out (ms since epoch); null before the game
  // starts. Timers are rebuilt from it after a restart.
  turnEndsAt: number | null
  expiresAt: Date
}

const cellSchema = new Schema<StoredCell>(
  { row: { type: Number, required: true }, column: { type: Number, required: true } },
  { _id: false }
)

const playerSchema = new Schema<StoredPlayer>(
  {
    id: { type: String, required: true },
    userName: { type: String, required: true },
    rating: { type: Number, required: true },
    score: { type: Number, default: 0 },
    selectedCells: { type: [Schema.Types.Mixed], default: [] },
    words: { type: [String], default: [] },
    isReady: { type: Boolean, default: false },
    country: { type: String, default: null }
  },
  { _id: false }
)

const messageSchema = new Schema<StoredChatMessage>(
  {
    senderId: { type: String, required: true },
    senderName: { type: String, required: true },
    message: { type: String, required: true },
    timestamp: { type: Number, required: true }
  },
  { _id: false }
)

const gameSchema = new Schema<IGame>(
  {
    _id: { type: String, required: true },
    player1: { type: playerSchema, required: true },
    player2: { type: playerSchema, required: true },
    gameGrid: { type: [[String]], required: true },
    turn: { type: String, required: true },
    lastSubmittedWord: { type: String, default: "" },
    lastSubmittedCells: { type: [cellSchema], default: [] },
    lastNewLetterCell: { type: cellSchema, default: null },
    status: { type: String, default: "inProgress" },
    startingWord: { type: String, required: true },
    messages: { type: [messageSchema], default: [] },
    wordDefinitions: { type: Schema.Types.Mixed, default: {} },
    ratingChanges: { type: Schema.Types.Mixed },
    turnEndsAt: { type: Number, default: null },
    expiresAt: { type: Date, required: true }
  },
  // Keep empty objects (wordDefinitions before the first word).
  { minimize: false }
)

// A returning player's game is found by their id.
gameSchema.index({ "player1.id": 1 })
gameSchema.index({ "player2.id": 1 })

// TTL index: Mongo removes a game once expiresAt passes (games nobody
// finished). Every save pushes it a day ahead.
gameSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const Game = mongoose.model<IGame>("Game", gameSchema)

export default Game
