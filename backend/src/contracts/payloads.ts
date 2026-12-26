// The server → client contract: the shape of every payload the app relies on.
//
// The backend owns these schemas (it is the provider). Payload builders are
// typed with the inferred types, so a builder that drops or renames a field
// fails `tsc`; the contract tests in src/__tests__/contracts/ run real payloads
// through the schemas. The app imports the types only (`import type` from
// `@contracts/payloads`), so drift breaks its lint too and no zod code ships to
// the client.
//
// Keep this file free of imports other than zod: the app's TypeScript compiles
// it as well.
//
// Objects describing *other* players are strict (unknown keys fail), which makes
// the schemas a second allow-list next to publicPayloads.ts: if an email or a
// new private field ever slips into a payload, the contract tests fail.

import { z } from "zod"

// ---- Building blocks ----

export const CellSchema = z.strictObject({
  row: z.number().int().min(0).max(4),
  column: z.number().int().min(0).max(4)
})
export type Cell = z.infer<typeof CellSchema>

export const RatingOutcomesSchema = z.strictObject({
  win: z.number(),
  draw: z.number(),
  loss: z.number()
})
export type RatingOutcomes = z.infer<typeof RatingOutcomesSchema>

export const RatingChangesSchema = z.strictObject({
  player1: RatingOutcomesSchema,
  player2: RatingOutcomesSchema
})
export type RatingChanges = z.infer<typeof RatingChangesSchema>

export const ChatMessageSchema = z.strictObject({
  senderId: z.string(),
  senderName: z.string(),
  message: z.string(),
  timestamp: z.number()
})
export type ChatMessage = z.infer<typeof ChatMessageSchema>

const GridSchema = z.array(z.array(z.string()).length(5)).length(5)

// ---- Lobby ----

export const PublicOnlineUserSchema = z.strictObject({
  _id: z.string(),
  userName: z.string(),
  rating: z.number(),
  country: z.string().nullable()
})
export type PublicOnlineUser = z.infer<typeof PublicOnlineUserSchema>

// `online-users-update`
export const OnlineUsersUpdatePayloadSchema = z.strictObject({
  onlineUsers: z.array(PublicOnlineUserSchema)
})
export type OnlineUsersUpdatePayload = z.infer<typeof OnlineUsersUpdatePayloadSchema>

// `player-entered-game`, to everyone online: drop pending invites to or from
// this player.
export const PlayerEnteredGamePayloadSchema = z.strictObject({
  playerId: z.string()
})
export type PlayerEnteredGamePayload = z.infer<typeof PlayerEnteredGamePayloadSchema>

// ---- Pre-game ----

export const PreGamePlayerSchema = z.strictObject({
  id: z.string(),
  userName: z.string(),
  rating: z.number(),
  country: z.string().nullable()
})
export type PreGamePlayer = z.infer<typeof PreGamePlayerSchema>

// `pre-game`
export const PreGamePayloadSchema = z.strictObject({
  gameId: z.string(),
  player1: PreGamePlayerSchema,
  player2: PreGamePlayerSchema,
  opponentUserName: z.string(),
  ratingChanges: RatingChangesSchema
})
export type PreGamePayload = z.infer<typeof PreGamePayloadSchema>

// ---- Game ----

export const PublicPlayerSchema = z.strictObject({
  id: z.string(),
  userName: z.string(),
  rating: z.number(),
  score: z.number(),
  selectedCells: z.array(CellSchema),
  words: z.array(z.string()),
  // Unset until the player first presses Ready.
  isReady: z.boolean().optional(),
  country: z.string().nullable()
})
export type PublicPlayer = z.infer<typeof PublicPlayerSchema>

export const PublicGameSchema = z.strictObject({
  player1: PublicPlayerSchema,
  player2: PublicPlayerSchema,
  gameGrid: GridSchema,
  // Id of the player whose turn it is.
  turn: z.string(),
  lastSubmittedWord: z.string(),
  lastSubmittedCells: z.array(CellSchema),
  lastNewLetterCell: CellSchema.nullable(),
  status: z.string(),
  startingWord: z.string(),
  messages: z.array(ChatMessageSchema),
  wordDefinitions: z.record(z.string(), z.string()),
  // Set at pre-game; a player who reloads during pre-game reads it from here.
  ratingChanges: RatingChangesSchema.optional()
})
export type PublicGame = z.infer<typeof PublicGameSchema>

// `game-start`
export const GameStartPayloadSchema = z.strictObject({
  gameId: z.string(),
  gameData: PublicGameSchema
})
export type GameStartPayload = z.infer<typeof GameStartPayloadSchema>

// `game-state-update` carries a PublicGame as is.

// `timer-start`: milliseconds left on the current turn.
export const TimerStartPayloadSchema = z.strictObject({
  duration: z.number().nonnegative()
})
export type TimerStartPayload = z.infer<typeof TimerStartPayloadSchema>

// `turn-expired`: id of the player whose turn it is now.
export const TurnExpiredPayloadSchema = z.strictObject({
  turn: z.string()
})
export type TurnExpiredPayload = z.infer<typeof TurnExpiredPayloadSchema>

// `submit-word-failure` carries the reason as a plain string.
export const SubmitWordFailurePayloadSchema = z.string()

// `receive-chat-message` carries a ChatMessage as is.

// `game-ended`, from the receiving player's point of view. Sent again on
// `user-connected` to a player who may have missed it while reconnecting, so
// the app shows it only for the game on its screen (`gameId`).
export const GameEndedPayloadSchema = z.strictObject({
  gameId: z.string(),
  result: z.enum(["win", "lose", "draw"]),
  ratingChange: z.number(),
  // Only on forfeits (quit, too many missed turns), worded for this player.
  reason: z.string().optional()
})
export type GameEndedPayload = z.infer<typeof GameEndedPayloadSchema>

// `rematch-offered` (the opponent asked for a rematch of this finished game)
// and `rematch-unavailable` (no rematch: the opponent left for the lobby, went
// offline or started another game). Matched by `gameId` to the result on screen.
export const RematchPayloadSchema = z.strictObject({
  gameId: z.string()
})
export type RematchPayload = z.infer<typeof RematchPayloadSchema>

// ---- REST ----

// `GET /api/getCurrentGameState` (200)
export const CurrentGameStateResponseSchema = z.strictObject({
  game: PublicGameSchema.extend({ gameId: z.string() })
})
export type CurrentGameStateResponse = z.infer<typeof CurrentGameStateResponseSchema>
