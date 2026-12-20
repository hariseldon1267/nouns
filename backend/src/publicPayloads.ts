// Shapes of player and game data that may be sent to *other* players.
//
// Everything a client receives about someone else goes through these
// allow-lists, so private fields (email above all) can't leak by accident when
// a new field is added to a user or a game. Add a field here only if every
// opponent and every online player is allowed to see it. The return types come
// from the client contract (contracts/payloads.ts), so a field the app relies on
// can't be dropped here without failing tsc.

import type { PublicGame, PublicOnlineUser, PublicPlayer } from "./contracts/payloads"

// Shown when an account has no userName. The schema requires one and the
// migrateUserNames migration backfilled old accounts, so this is a safety net,
// not a code path anyone should normally hit. Never fall back to the email.
export const FALLBACK_DISPLAY_NAME = "Player"

export function displayName(user: { userName?: string | null } | null | undefined): string {
  const name = user?.userName?.trim()
  return name ? name : FALLBACK_DISPLAY_NAME
}

export function guestDisplayName(guestId: string): string {
  return `Guest-${guestId.slice(-6)}`
}

export function toPublicOnlineUser(user: any): PublicOnlineUser {
  return {
    _id: String(user._id),
    userName: displayName(user),
    rating: user.rating ?? 1000,
    country: user.country ?? null
  }
}

function toPublicPlayer(player: any): PublicPlayer {
  if (!player) return player
  return {
    id: player.id,
    userName: displayName(player),
    rating: player.rating ?? 1000,
    score: player.score,
    selectedCells: player.selectedCells,
    words: player.words,
    isReady: player.isReady,
    country: player.country ?? null
  }
}

// The game as both players may see it. Server-only state (timers, anything new
// that isn't listed here) stays on the server.
export function toPublicGame(game: any): PublicGame {
  return {
    player1: toPublicPlayer(game.player1),
    player2: toPublicPlayer(game.player2),
    gameGrid: game.gameGrid,
    turn: game.turn,
    lastSubmittedWord: game.lastSubmittedWord,
    lastSubmittedCells: game.lastSubmittedCells,
    lastNewLetterCell: game.lastNewLetterCell,
    status: game.status,
    startingWord: game.startingWord,
    messages: game.messages,
    wordDefinitions: game.wordDefinitions,
    ratingChanges: game.ratingChanges
  }
}
