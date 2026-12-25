import { describe, expect, it } from "@jest/globals"

import { emptyPlayer, playerFrom } from "@/game/players"

describe("playerFrom", () => {
  it("gives a pre-game player (no score or words yet) 0 and []", () => {
    expect(playerFrom({ id: "u1", userName: "Ann", rating: 1200, country: "KZ" })).toEqual({
      id: "u1",
      name: "Ann",
      rating: 1200,
      country: "KZ",
      score: 0,
      words: []
    })
  })

  it("keeps an in-game player's score and words", () => {
    const player = playerFrom({
      id: "u2",
      userName: "Bo",
      rating: 980,
      country: null,
      score: 7,
      selectedCells: [],
      words: ["HOUSE", "US"]
    })
    expect(player).toMatchObject({ name: "Bo", score: 7, words: ["HOUSE", "US"] })
  })
})

describe("emptyPlayer", () => {
  it("starts at the default rating with nothing played", () => {
    expect(emptyPlayer()).toEqual({ id: null, name: "", rating: 1000, country: null, score: 0, words: [] })
  })
})
