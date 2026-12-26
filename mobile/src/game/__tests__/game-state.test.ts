import { describe, expect, it } from "@jest/globals"

import { emptyGrid, gameReducer, initialGameState, type GameAction, type GameState } from "@/game/game-state"
import type {
  Cell,
  ChatMessage,
  CurrentGameStateResponse,
  PreGamePayload,
  PublicGame,
  PublicPlayer
} from "@contracts/payloads"

const ME = "me"
const THEM = "them"
const c = (row: number, column: number): Cell => ({ row, column })

// Row 2 is the starting word.
const startGrid = (): string[][] => {
  const g = emptyGrid()
  g[2] = ["H", "O", "U", "S", "E"]
  return g
}

const publicPlayer = (id: string, overrides: Partial<PublicPlayer> = {}): PublicPlayer => ({
  id,
  userName: id.toUpperCase(),
  rating: 1000,
  score: 0,
  selectedCells: [],
  words: [],
  country: null,
  ...overrides
})

const publicGame = (overrides: Partial<PublicGame> = {}): PublicGame => ({
  player1: publicPlayer(ME),
  player2: publicPlayer(THEM),
  gameGrid: startGrid(),
  turn: ME,
  lastSubmittedWord: "",
  lastSubmittedCells: [],
  lastNewLetterCell: null,
  status: "inProgress",
  startingWord: "HOUSE",
  messages: [],
  wordDefinitions: {},
  ...overrides
})

const ratingChanges = {
  player1: { win: 16, draw: 0, loss: -16 },
  player2: { win: 16, draw: 0, loss: -16 }
}

const preGamePayload = (): PreGamePayload => ({
  gameId: "g1",
  player1: { id: ME, userName: "ME", rating: 1000, country: null },
  player2: { id: THEM, userName: "THEM", rating: 1100, country: "KZ" },
  opponentUserName: "THEM",
  ratingChanges
})

const chat = (message: string): ChatMessage => ({ senderId: THEM, senderName: "THEM", message, timestamp: 1 })

const run = (state: GameState, ...actions: GameAction[]): GameState => actions.reduce(gameReducer, state)

// In game g1, my turn, start grid.
const inGame = (overrides: Partial<PublicGame> = {}): GameState =>
  gameReducer(initialGameState, { type: "game-start", payload: { gameId: "g1", gameData: publicGame(overrides) } })

// My turn, "S" placed at (1, 2), "HOUS" traced up through it.
const midTurn = (): GameState =>
  run(
    inGame(),
    { type: "letter-placed", cell: c(1, 2), letter: "s" },
    ...[c(2, 0), c(2, 1), c(2, 2), c(1, 2)].map((cell): GameAction => ({ type: "cell-tapped", cell, userId: ME }))
  )

describe("pre-game", () => {
  it("sets the players and rating preview and resets the last game", () => {
    const ended = run(midTurn(), {
      type: "game-ended",
      payload: { gameId: "g1", result: "win", ratingChange: 12, reason: "Opponent quit" }
    })
    const state = gameReducer(ended, { type: "pre-game", payload: { ...preGamePayload(), gameId: "g2" } })

    expect(state.phase).toBe("preGame")
    expect(state.gameId).toBe("g2")
    expect(state.player2).toMatchObject({ id: THEM, name: "THEM", rating: 1100, country: "KZ", score: 0, words: [] })
    expect(state.ratingChanges).toEqual(ratingChanges)
    expect(state.opponentReady).toBe(false)
    expect(state.result).toBeNull()
    expect(state.endReason).toBeNull()
    expect(state.ratingChange).toBe(0)
    expect(state.grid).toEqual(emptyGrid())
    expect(state.selectedCells).toEqual([])
    expect(state.newLetterCell).toBeNull()
  })

  it("opponent-ready marks the opponent ready", () => {
    const state = run(initialGameState, { type: "pre-game", payload: preGamePayload() }, { type: "opponent-ready" })
    expect(state.opponentReady).toBe(true)
    expect(gameReducer(state, { type: "opponent-ready" })).toBe(state)
  })

  it.each(["pre-game-cancelled", "left-pre-game"] as const)("%s goes back to idle", (type) => {
    const ready = run(initialGameState, { type: "pre-game", payload: preGamePayload() }, { type: "opponent-ready" })
    const state = gameReducer(ready, { type })
    expect(state.phase).toBe("idle")
    expect(state.gameId).toBe("")
    expect(state.opponentReady).toBe(false)
  })
})

describe("game-start", () => {
  it("shows the board and clears what the last game left", () => {
    const before: GameState = {
      ...initialGameState,
      phase: "preGame",
      lastSubmittedWord: "OLD",
      highlightCells: [c(0, 0)],
      wordDefinitions: { OLD: "not new" },
      messages: [chat("hi")],
      unreadCount: 1,
      chatOpen: true
    }
    const state = gameReducer(before, { type: "game-start", payload: { gameId: "g1", gameData: publicGame() } })

    expect(state.phase).toBe("inGame")
    expect(state.gameId).toBe("g1")
    expect(state.grid).toEqual(startGrid())
    expect(state.turnPlayerId).toBe(ME)
    expect(state.lastSubmittedWord).toBe("")
    expect(state.highlightCells).toEqual([])
    expect(state.wordDefinitions).toEqual({})
    expect(state.messages).toEqual([])
    expect(state.unreadCount).toBe(0)
    expect(state.chatOpen).toBe(false)
  })
})

describe("game-state-update", () => {
  const afterMove = (): PublicGame => {
    const gameGrid = startGrid()
    gameGrid[1][2] = "S"
    return publicGame({
      gameGrid,
      turn: THEM,
      player1: publicPlayer(ME, { score: 4, words: ["HOUS"] }),
      lastSubmittedWord: "HOUS",
      lastSubmittedCells: [c(2, 0), c(2, 1), c(2, 2), c(1, 2)],
      lastNewLetterCell: c(1, 2),
      wordDefinitions: { HOUS: "a house" },
      messages: [chat("nice")]
    })
  }

  it("takes the server's game and clears the turn input", () => {
    const state = gameReducer(midTurn(), { type: "game-state-update", payload: afterMove() })

    expect(state.grid[1][2]).toBe("S")
    expect(state.turnPlayerId).toBe(THEM)
    expect(state.player1).toMatchObject({ score: 4, words: ["HOUS"] })
    expect(state.lastNewLetterCell).toEqual(c(1, 2))
    expect(state.lastSubmittedWord).toBe("HOUS")
    expect(state.wordDefinitions).toEqual({ HOUS: "a house" })
    expect(state.messages).toEqual([chat("nice")])
    expect(state.selectedCells).toEqual([])
    expect(state.newLetterCell).toBeNull()
  })

  it("highlights the last word's cells, or nothing for an empty list", () => {
    const highlighted = gameReducer(inGame(), { type: "game-state-update", payload: afterMove() })
    expect(highlighted.highlightCells).toEqual(afterMove().lastSubmittedCells)

    const cleared = gameReducer(highlighted, {
      type: "game-state-update",
      payload: { ...afterMove(), lastSubmittedCells: [] }
    })
    expect(cleared.highlightCells).toEqual([])
  })
})

describe("turn-expired", () => {
  it("switches the turn and clears the selection and placed letter", () => {
    const state = gameReducer(midTurn(), { type: "turn-expired", payload: { turn: THEM } })
    expect(state.turnPlayerId).toBe(THEM)
    expect(state.selectedCells).toEqual([])
    expect(state.newLetterCell).toBeNull()
  })
})

describe("word errors", () => {
  it.each(["submit-word-failure", "word-error"] as const)("%s shows the message", (type) => {
    expect(gameReducer(inGame(), { type, message: "Not a word" }).wordError).toBe("Not a word")
  })
})

describe("game-ended", () => {
  it("is ignored for a game that isn't on screen", () => {
    const state = midTurn()
    const next = gameReducer(state, {
      type: "game-ended",
      payload: { gameId: "old", result: "lose", ratingChange: -16 }
    })
    expect(next).toBe(state)
  })

  it("shows the result and keeps the chat's messages, closing the phone's chat sheet", () => {
    const state = run(
      midTurn(),
      { type: "chat-received", message: chat("gg") },
      { type: "chat-opened" },
      { type: "game-ended", payload: { gameId: "g1", result: "win", ratingChange: 16, reason: "Opponent quit" } }
    )
    expect(state.result).toBe("win")
    expect(state.endReason).toBe("Opponent quit")
    expect(state.ratingChange).toBe(16)
    expect(state.messages.map((m) => m.message)).toEqual(["gg"])
    expect(state.unreadCount).toBe(0)
    expect(state.chatOpen).toBe(false)
  })

  it("a second copy of the result (resent after a reconnect) changes nothing", () => {
    const ended = gameReducer(inGame(), {
      type: "game-ended",
      payload: { gameId: "g1", result: "win", ratingChange: 16 }
    })
    const offered = gameReducer(ended, { type: "rematch-offered", gameId: "g1" })
    const again = gameReducer(offered, {
      type: "game-ended",
      payload: { gameId: "g1", result: "win", ratingChange: 16 }
    })
    expect(again).toBe(offered)
  })

  it("has no reason unless it was a forfeit", () => {
    const state = gameReducer(inGame(), {
      type: "game-ended",
      payload: { gameId: "g1", result: "draw", ratingChange: 0 }
    })
    expect(state.result).toBe("draw")
    expect(state.endReason).toBeNull()
  })
})

describe("chat", () => {
  it("counts unread messages only while the chat is closed", () => {
    const closed = run(
      inGame(),
      { type: "chat-received", message: chat("a") },
      { type: "chat-received", message: chat("b") }
    )
    expect(closed.messages.map((m) => m.message)).toEqual(["a", "b"])
    expect(closed.unreadCount).toBe(2)

    const opened = gameReducer(closed, { type: "chat-opened" })
    expect(opened.chatOpen).toBe(true)
    expect(opened.unreadCount).toBe(0)

    const whileOpen = gameReducer(opened, { type: "chat-received", message: chat("c") })
    expect(whileOpen.messages).toHaveLength(3)
    expect(whileOpen.unreadCount).toBe(0)
    expect(gameReducer(whileOpen, { type: "chat-opened" })).toBe(whileOpen)
  })

  it("chat-closed closes it, and changes nothing when it's closed", () => {
    const open = gameReducer(inGame(), { type: "chat-opened" })
    const closed = gameReducer(open, { type: "chat-closed" })
    expect(closed.chatOpen).toBe(false)
    expect(gameReducer(closed, { type: "chat-closed" })).toBe(closed)
  })
})

describe("rematch", () => {
  const ended = () =>
    gameReducer(inGame(), { type: "game-ended", payload: { gameId: "g1", result: "lose", ratingChange: -16 } })

  it("starts with none, and pressing Rematch marks it sent", () => {
    expect(ended().rematch).toBe("none")
    const sent = gameReducer(ended(), { type: "rematch-sent" })
    expect(sent.rematch).toBe("sent")
    expect(gameReducer(sent, { type: "rematch-sent" })).toBe(sent)
  })

  it("the opponent's offer shows as received", () => {
    expect(gameReducer(ended(), { type: "rematch-offered", gameId: "g1" }).rematch).toBe("received")
  })

  it("once the opponent leaves it's unavailable, and stays so", () => {
    const off = run(ended(), { type: "rematch-sent" }, { type: "rematch-unavailable", gameId: "g1" })
    expect(off.rematch).toBe("unavailable")
    expect(gameReducer(off, { type: "rematch-sent" })).toBe(off)
    expect(gameReducer(off, { type: "rematch-offered", gameId: "g1" })).toBe(off)
  })

  it("ignores events for another game, and everything before the game ends", () => {
    const state = ended()
    expect(gameReducer(state, { type: "rematch-offered", gameId: "old" })).toBe(state)
    expect(gameReducer(state, { type: "rematch-unavailable", gameId: "old" })).toBe(state)
    const playing = inGame()
    expect(gameReducer(playing, { type: "rematch-offered", gameId: "g1" })).toBe(playing)
    expect(gameReducer(playing, { type: "rematch-sent" })).toBe(playing)
  })

  it("the rematch's pre-game and game-start reset it, and the new game's chat starts empty", () => {
    const withChat = run(
      inGame(),
      { type: "chat-received", message: chat("gg") },
      { type: "game-ended", payload: { gameId: "g1", result: "lose", ratingChange: -16 } },
      { type: "rematch-sent" }
    )
    const preGame = gameReducer(withChat, { type: "pre-game", payload: { ...preGamePayload(), gameId: "g2" } })
    expect(preGame.rematch).toBe("none")
    const started = gameReducer(preGame, {
      type: "game-start",
      payload: { gameId: "g2", gameData: publicGame() }
    })
    expect(started.messages).toEqual([])
    expect(started.rematch).toBe("none")
  })
})

describe("restored", () => {
  const response = (overrides: Partial<PublicGame> = {}): CurrentGameStateResponse["game"] => ({
    ...publicGame(overrides),
    gameId: "g7"
  })

  it.each([
    ["player1", publicPlayer(ME), publicPlayer(THEM, { isReady: true })],
    ["player2", publicPlayer(THEM, { isReady: true }), publicPlayer(ME)]
  ])("pre-game, me as %s: takes the opponent's ready flag", (_slot, player1, player2) => {
    const state = gameReducer(initialGameState, {
      type: "restored",
      game: response({ player1, player2, ratingChanges }),
      userId: ME
    })
    expect(state.phase).toBe("preGame")
    expect(state.gameId).toBe("g7")
    expect(state.opponentReady).toBe(true)
    expect(state.ratingChanges).toEqual(ratingChanges)
    expect(state.grid).toEqual(emptyGrid())
    expect(state.result).toBeNull()
  })

  it("pre-game: my own ready flag doesn't count as the opponent's", () => {
    const state = gameReducer(initialGameState, {
      type: "restored",
      game: response({ player1: publicPlayer(THEM), player2: publicPlayer(ME, { isReady: true }) }),
      userId: ME
    })
    expect(state.opponentReady).toBe(false)
    expect(state.ratingChanges).toBeNull()
  })

  it("in game: shows the board and the chat history", () => {
    const state = gameReducer(initialGameState, {
      type: "restored",
      game: response({
        player1: publicPlayer(ME, { isReady: true }),
        player2: publicPlayer(THEM, { isReady: true }),
        turn: THEM,
        lastSubmittedWord: "HOUSE",
        lastNewLetterCell: c(1, 1),
        wordDefinitions: { HOUSE: "a building" },
        messages: [chat("back?")]
      }),
      userId: ME
    })
    expect(state.phase).toBe("inGame")
    expect(state.gameId).toBe("g7")
    expect(state.grid).toEqual(startGrid())
    expect(state.turnPlayerId).toBe(THEM)
    expect(state.lastSubmittedWord).toBe("HOUSE")
    expect(state.lastNewLetterCell).toEqual(c(1, 1))
    expect(state.wordDefinitions).toEqual({ HOUSE: "a building" })
    expect(state.messages).toEqual([chat("back?")])
    expect(state.unreadCount).toBe(0)
    expect(state.chatOpen).toBe(false)
  })

  it("is ignored once a game is on screen", () => {
    const state = inGame()
    expect(gameReducer(state, { type: "restored", game: response(), userId: ME })).toBe(state)
  })
})

describe("turn input", () => {
  it("letter-placed: uppercased, first character only, once per turn", () => {
    const placed = gameReducer(inGame(), { type: "letter-placed", cell: c(1, 2), letter: "sx" })
    expect(placed.grid[1][2]).toBe("S")
    expect(placed.newLetterCell).toEqual(c(1, 2))

    expect(gameReducer(placed, { type: "letter-placed", cell: c(3, 3), letter: "a" })).toBe(placed)
  })

  it("letter-placed: ignores an empty letter", () => {
    const state = inGame()
    expect(gameReducer(state, { type: "letter-placed", cell: c(1, 2), letter: "" })).toBe(state)
  })

  it("letter-placed: ignores a letter outside the alphabet (Cyrillic look-alike, digit)", () => {
    const state = inGame()
    for (const letter of ["С", "с", "7"]) {
      expect(gameReducer(state, { type: "letter-placed", cell: c(1, 2), letter })).toBe(state)
    }
  })

  it("selection-reset removes the placed letter and the traced path", () => {
    const state = gameReducer(midTurn(), { type: "selection-reset" })
    expect(state.grid).toEqual(startGrid())
    expect(state.selectedCells).toEqual([])
    expect(state.newLetterCell).toBeNull()

    expect(gameReducer(state, { type: "selection-reset" })).toBe(state)
  })

  it("cell-tapped traces a path on my turn only", () => {
    expect(midTurn().selectedCells).toEqual([c(2, 0), c(2, 1), c(2, 2), c(1, 2)])

    const theirTurn = gameReducer(inGame({ turn: THEM }), { type: "letter-placed", cell: c(1, 2), letter: "s" })
    expect(gameReducer(theirTurn, { type: "cell-tapped", cell: c(1, 2), userId: ME })).toBe(theirTurn)
  })

  it("cell-dragged chains on the latest selection, and backs up", () => {
    const placed = gameReducer(inGame(), { type: "letter-placed", cell: c(1, 2), letter: "s" })
    const drag = (cell: Cell): GameAction => ({ type: "cell-dragged", cell, userId: ME })

    const traced = run(placed, drag(c(1, 2)), drag(c(2, 2)), drag(c(2, 3)))
    expect(traced.selectedCells).toEqual([c(1, 2), c(2, 2), c(2, 3)])
    expect(gameReducer(traced, drag(c(2, 3)))).toBe(traced)
    expect(gameReducer(traced, drag(c(2, 2))).selectedCells).toEqual([c(1, 2), c(2, 2)])
  })
})

describe("starting word in the word box", () => {
  const played = (word: string): GameAction => {
    const grid = startGrid()
    grid[1][2] = "S"
    return { type: "game-state-update", payload: publicGame({ gameGrid: grid, turn: THEM, lastSubmittedWord: word }) }
  }

  it("game-start shows it to both players", () => {
    expect(inGame().startingWord).toBe("HOUSE")
    expect(inGame({ turn: THEM }).startingWord).toBe("HOUSE")
  })

  it("goes once I start my turn, and a reset or a missed turn doesn't bring it back", () => {
    const placed = gameReducer(inGame(), { type: "letter-placed", cell: c(1, 2), letter: "s" })
    expect(placed.startingWord).toBe("")

    // A tap that selects nothing (no letter placed yet) keeps it.
    expect(gameReducer(inGame(), { type: "cell-tapped", cell: c(2, 0), userId: ME }).startingWord).toBe("HOUSE")

    const reset = gameReducer(midTurn(), { type: "selection-reset" })
    expect(reset.startingWord).toBe("")
    const expired = run(
      reset,
      { type: "turn-expired", payload: { turn: THEM } },
      { type: "game-state-update", payload: publicGame({ turn: THEM }) }
    )
    expect(expired.startingWord).toBe("")
  })

  it("stays for the waiting player until a word is played", () => {
    const waiting = inGame({ turn: THEM })
    expect(gameReducer(waiting, { type: "cell-tapped", cell: c(2, 0), userId: ME }).startingWord).toBe("HOUSE")
    // The opponent missed their turn: still no word.
    expect(gameReducer(waiting, { type: "game-state-update", payload: publicGame() }).startingWord).toBe("HOUSE")

    const afterWord = gameReducer(waiting, played("HOUS"))
    expect(afterWord.startingWord).toBe("")
    // A missed turn after it clears the last word; the starting word stays gone.
    expect(gameReducer(afterWord, { type: "game-state-update", payload: publicGame() }).startingWord).toBe("")
  })

  it("goes when the board has more letters than the starting word, even with no last word", () => {
    const grid = startGrid()
    grid[0][0] = "A"
    const update: GameAction = { type: "game-state-update", payload: publicGame({ gameGrid: grid, turn: THEM }) }
    expect(gameReducer(inGame({ turn: THEM }), update).startingWord).toBe("")
  })

  it("restored: shown only while no word has been played", () => {
    const ready = { player1: publicPlayer(ME, { isReady: true }), player2: publicPlayer(THEM, { isReady: true }) }
    const restore = (overrides: Partial<PublicGame>) =>
      gameReducer(initialGameState, { type: "restored", game: { ...publicGame({ ...ready, ...overrides }), gameId: "g7" }, userId: ME })

    expect(restore({}).startingWord).toBe("HOUSE")
    const grid = startGrid()
    grid[1][2] = "S"
    expect(restore({ gameGrid: grid }).startingWord).toBe("")
  })
})

describe("returned-to-lobby", () => {
  it("resets everything to the initial state", () => {
    const ended = run(midTurn(), { type: "game-ended", payload: { gameId: "g1", result: "lose", ratingChange: -16 } })
    expect(gameReducer(ended, { type: "returned-to-lobby" })).toEqual(initialGameState)
  })
})

describe("timeouts", () => {
  it("highlight-expired clears only the highlights", () => {
    const state: GameState = { ...inGame(), highlightCells: [c(1, 2)], wordError: "Not a word" }
    const next = gameReducer(state, { type: "highlight-expired" })
    expect(next.highlightCells).toEqual([])
    expect(next.wordError).toBe("Not a word")
    expect(gameReducer(next, { type: "highlight-expired" })).toBe(next)
  })

  it("word-error-expired clears only the error", () => {
    const state: GameState = { ...inGame(), highlightCells: [c(1, 2)], wordError: "Not a word" }
    const next = gameReducer(state, { type: "word-error-expired" })
    expect(next.wordError).toBeNull()
    expect(next.highlightCells).toEqual([c(1, 2)])
    expect(gameReducer(next, { type: "word-error-expired" })).toBe(next)
  })
})
