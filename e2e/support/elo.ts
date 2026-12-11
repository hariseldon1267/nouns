// Expected rating changes, so specs assert `elo(1000, 1000).winner` rather than a
// bare +16. Mirrors calculateNewEloRatings in backend/src/utils.ts (K = 32,
// rounded new ratings); it is duplicated rather than imported because that module
// pulls in the database layer.
const K = 32

const expected = (rating: number, opponent: number) => 1 / (1 + Math.pow(10, (opponent - rating) / 400))

export function elo(winnerRating: number, loserRating: number) {
  const winnerNew = Math.round(winnerRating + K * (1 - expected(winnerRating, loserRating)))
  const loserNew = Math.round(loserRating + K * (0 - expected(loserRating, winnerRating)))
  return {
    winner: winnerNew - winnerRating,
    loser: loserNew - loserRating,
    winnerNew,
    loserNew
  }
}

// How the app renders a rating change: "+16", "-16", "0".
export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`)
