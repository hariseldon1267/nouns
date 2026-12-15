// Expected rating changes, so specs assert `elo(1000, 1000).winner` rather than a
// bare +16. An independent copy of backend/src/elo.ts (K = 32, changes rounded
// half away from zero): kept separate on purpose so the suite checks the app's
// maths instead of reusing it.
const K = 32

const expected = (rating: number, opponent: number) => 1 / (1 + Math.pow(10, (opponent - rating) / 400))

const round = (x: number) => (x < 0 ? -Math.round(-x) : Math.round(x)) + 0

// Points a player rated `rating` gets for scoring `score` (1 win, 0.5 draw, 0 loss).
const change = (rating: number, opponent: number, score: number) => round(K * (score - expected(rating, opponent)))

export function elo(winnerRating: number, loserRating: number) {
  const winner = change(winnerRating, loserRating, 1)
  const loser = change(loserRating, winnerRating, 0)
  return { winner, loser, winnerNew: winnerRating + winner, loserNew: loserRating + loser }
}

// A draw: the lower-rated player gains what the higher-rated one loses.
export function eloDraw(ratingA: number, ratingB: number) {
  const a = change(ratingA, ratingB, 0.5)
  const b = change(ratingB, ratingA, 0.5)
  return { a, b, aNew: ratingA + a, bNew: ratingB + b }
}

// The pre-game "Potential Rating Changes" a player rated `rating` sees.
export function eloPreview(rating: number, opponent: number) {
  return { win: change(rating, opponent, 1), draw: change(rating, opponent, 0.5), lose: change(rating, opponent, 0) }
}

// How the app renders a rating change: "+16", "-16", "0".
export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`)
