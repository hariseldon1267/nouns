// Elo rating maths: the single source for both the pre-game preview ("Win +16 /
// Draw 0 / Lose -16") and the rating change applied when a game ends, so the
// two can't drift apart. Pure functions, no database.

export const ELO_K = 32

// A player's score in one game: win 1, draw ½, loss 0.
export type GameScore = 1 | 0.5 | 0

export type GameResult = "player1Wins" | "player2Wins" | "draw"

export type RatingOutcomes = { win: number; draw: number; loss: number }

/** Probability (0–1) that a player rated `rating` beats one rated `opponent`. */
export function expectedScore(rating: number, opponent: number): number {
  return 1 / (1 + Math.pow(10, (opponent - rating) / 400))
}

// Rounds half away from zero, so the two sides of a game always move by the same
// amount in opposite directions (Math.round(-2.5) is -2 but Math.round(2.5) is 3).
// The trailing `+ 0` turns -0 into 0.
function roundSymmetric(x: number): number {
  return (x < 0 ? -Math.round(-x) : Math.round(x)) + 0
}

/** Points a player rated `rating` gains (or loses, if negative) by scoring `score` against `opponent`. */
export function ratingChange(rating: number, opponent: number, score: GameScore, k: number = ELO_K): number {
  return roundSymmetric(k * (score - expectedScore(rating, opponent)))
}

/** What a player stands to gain or lose for each outcome: the pre-game preview. */
export function ratingOutcomes(rating: number, opponent: number): RatingOutcomes {
  return {
    win: ratingChange(rating, opponent, 1),
    draw: ratingChange(rating, opponent, 0.5),
    loss: ratingChange(rating, opponent, 0)
  }
}

/** The rating change each player gets for a finished game. */
export function ratingChangesForResult(
  player1Rating: number,
  player2Rating: number,
  result: GameResult
): { player1Change: number; player2Change: number } {
  const player1Score: GameScore = result === "player1Wins" ? 1 : result === "draw" ? 0.5 : 0
  const player2Score = (1 - player1Score) as GameScore
  return {
    player1Change: ratingChange(player1Rating, player2Rating, player1Score),
    player2Change: ratingChange(player2Rating, player1Rating, player2Score)
  }
}
