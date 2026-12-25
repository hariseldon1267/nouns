import type { PreGamePlayer, PublicPlayer } from "@contracts/payloads"

export interface GamePlayer {
  id: string | null
  name: string
  rating: number
  country: string | null
  score: number
  words: string[]
}

export const emptyPlayer = (): GamePlayer => ({ id: null, name: "", rating: 1000, country: null, score: 0, words: [] })

// Pre-game players have no score or words yet.
export const playerFrom = (p: PreGamePlayer | PublicPlayer): GamePlayer => ({
  id: p.id,
  name: p.userName,
  rating: p.rating,
  country: p.country,
  score: "score" in p ? p.score : 0,
  words: "words" in p ? p.words : []
})
