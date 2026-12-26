import { toBoardLetter } from "@/game/alphabet"
import { emptyPlayer, playerFrom, type GamePlayer } from "@/game/players"
import { dragOverCell, tapCell } from "@/game/selection"
import type {
  Cell,
  ChatMessage,
  CurrentGameStateResponse,
  GameEndedPayload,
  GameStartPayload,
  PreGamePayload,
  PublicGame,
  RatingChanges,
  TurnExpiredPayload
} from "@contracts/payloads"

// What happens to the game on screen when something happens: a server event, a
// restore after a (re)connect, a tap. Pure, so plain unit tests pin the rules
// down (src/game/__tests__/game-state.test.ts). GameProvider holds the state
// with useReducer and keeps the side effects (timers, socket emits, fetches).

export type GamePhase = "idle" | "preGame" | "inGame"
export type GameResult = GameEndedPayload["result"]
// After the game: none yet, I offered, the opponent offered, or it's off (the
// opponent left, or the server refused).
export type RematchState = "none" | "sent" | "received" | "unavailable"

export interface GameState {
  phase: GamePhase
  gameId: string
  grid: string[][]
  player1: GamePlayer
  player2: GamePlayer
  turnPlayerId: string | null
  opponentReady: boolean
  ratingChanges: RatingChanges | null
  lastNewLetterCell: Cell | null
  // The last word's cells, highlighted for a moment after each move.
  highlightCells: Cell[]
  wordDefinitions: Record<string, string>
  result: GameResult | null
  endReason: string | null
  ratingChange: number
  wordError: string | null
  // This turn's input: the traced path and the placed letter.
  selectedCells: Cell[]
  newLetterCell: Cell | null
  // Last word submitted in the game (server state), shown in the word box for
  // both players once a turn's selection is cleared.
  lastSubmittedWord: string
  // The game's starting word, shown in the word box until there's another word
  // to show: dropped for good once a word is played, or once this player starts
  // a selection (so clearing it or a missed turn doesn't bring it back).
  startingWord: string
  messages: ChatMessage[]
  unreadCount: number
  chatOpen: boolean
  rematch: RematchState
}

export const emptyGrid = (): string[][] => Array.from({ length: 5 }, () => Array(5).fill(""))

export const initialGameState: GameState = {
  phase: "idle",
  gameId: "",
  grid: emptyGrid(),
  player1: emptyPlayer(),
  player2: emptyPlayer(),
  turnPlayerId: null,
  opponentReady: false,
  ratingChanges: null,
  lastNewLetterCell: null,
  highlightCells: [],
  wordDefinitions: {},
  result: null,
  endReason: null,
  ratingChange: 0,
  wordError: null,
  selectedCells: [],
  newLetterCell: null,
  lastSubmittedWord: "",
  startingWord: "",
  messages: [],
  unreadCount: 0,
  chatOpen: false,
  rematch: "none"
}

export type GameAction =
  // Server events
  | { type: "pre-game"; payload: PreGamePayload }
  | { type: "opponent-ready" }
  | { type: "pre-game-cancelled" }
  | { type: "game-start"; payload: GameStartPayload }
  | { type: "game-state-update"; payload: PublicGame }
  | { type: "turn-expired"; payload: TurnExpiredPayload }
  | { type: "submit-word-failure"; message: string }
  | { type: "game-ended"; payload: GameEndedPayload }
  | { type: "chat-received"; message: ChatMessage }
  | { type: "rematch-offered"; gameId: string }
  | { type: "rematch-unavailable"; gameId: string }
  // The game the server has for this user, fetched on (re)connect. The user id
  // tells which player is the opponent.
  | { type: "restored"; game: CurrentGameStateResponse["game"]; userId: string }
  // Player input. The user id decides whether it's their turn.
  | { type: "cell-tapped"; cell: Cell; userId: string | null }
  | { type: "cell-dragged"; cell: Cell; userId: string | null }
  | { type: "letter-placed"; cell: Cell; letter: string }
  | { type: "selection-reset" }
  | { type: "word-error"; message: string }
  // Lobby, chat, timeouts
  | { type: "left-pre-game" }
  | { type: "returned-to-lobby" }
  | { type: "chat-opened" }
  | { type: "chat-closed" }
  | { type: "rematch-sent" }
  | { type: "highlight-expired" }
  | { type: "word-error-expired" }

const noTurnInput = { selectedCells: [] as Cell[], newLetterCell: null }

const withCell = (grid: string[][], { row, column }: Cell, value: string): string[][] =>
  grid.map((r, i) => (i === row ? r.map((v, j) => (j === column ? value : v)) : r))

// Only the starting word on the board: no word has been played yet.
const noWordPlayed = (grid: string[][]) => grid.flat().filter(Boolean).length <= 5

// The server's game, as both game-start and game-state-update show it.
const boardOf = (game: PublicGame) => ({
  grid: game.gameGrid,
  turnPlayerId: game.turn,
  player1: playerFrom(game.player1),
  player2: playerFrom(game.player2)
})

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case "pre-game": {
      const p = action.payload
      return {
        ...state,
        ...noTurnInput,
        phase: "preGame",
        gameId: p.gameId,
        player1: playerFrom(p.player1),
        player2: playerFrom(p.player2),
        ratingChanges: p.ratingChanges,
        opponentReady: false,
        result: null,
        endReason: null,
        ratingChange: 0,
        grid: emptyGrid(),
        rematch: "none"
      }
    }

    case "opponent-ready":
      return state.opponentReady ? state : { ...state, opponentReady: true }

    case "pre-game-cancelled":
    case "left-pre-game":
      return { ...state, phase: "idle", gameId: "", opponentReady: false }

    case "game-start":
      return {
        ...state,
        ...boardOf(action.payload.gameData),
        ...noTurnInput,
        phase: "inGame",
        gameId: action.payload.gameId,
        lastNewLetterCell: null,
        lastSubmittedWord: "",
        startingWord: action.payload.gameData.startingWord,
        highlightCells: [],
        wordDefinitions: {},
        messages: [],
        unreadCount: 0,
        chatOpen: false,
        rematch: "none"
      }

    case "game-state-update": {
      const game = action.payload
      return {
        ...state,
        ...boardOf(game),
        ...noTurnInput,
        lastNewLetterCell: game.lastNewLetterCell,
        lastSubmittedWord: game.lastSubmittedWord,
        startingWord: game.lastSubmittedWord || !noWordPlayed(game.gameGrid) ? "" : state.startingWord,
        wordDefinitions: game.wordDefinitions,
        // The server sends the chat history, which restores it on reconnect.
        messages: game.messages,
        highlightCells: game.lastSubmittedCells
      }
    }

    case "turn-expired":
      return { ...state, ...noTurnInput, turnPlayerId: action.payload.turn }

    case "submit-word-failure":
    case "word-error":
      return { ...state, wordError: action.message }

    case "game-ended": {
      // The server sends a result again after a reconnect, in case it was
      // missed; only the game on screen takes it (not one already left).
      // The chat stays readable (closed to new messages) until the lobby; the
      // phone's chat sheet closes so the result shows.
      const p = action.payload
      if (p.gameId !== state.gameId) return state
      if (state.result !== null) return state
      return {
        ...state,
        result: p.result,
        endReason: p.reason ?? null,
        ratingChange: p.ratingChange,
        unreadCount: 0,
        chatOpen: false
      }
    }

    // Rematch events only count for the finished game on screen.
    case "rematch-offered":
      if (action.gameId !== state.gameId || state.result === null) return state
      if (state.rematch === "received" || state.rematch === "unavailable") return state
      return { ...state, rematch: "received" }

    case "rematch-unavailable":
      if (action.gameId !== state.gameId || state.result === null) return state
      return state.rematch === "unavailable" ? state : { ...state, rematch: "unavailable" }

    case "rematch-sent":
      if (state.result === null || state.rematch === "sent" || state.rematch === "unavailable") return state
      return { ...state, rematch: "sent" }

    case "chat-received":
      return {
        ...state,
        messages: [...state.messages, action.message],
        unreadCount: state.chatOpen ? state.unreadCount : state.unreadCount + 1
      }

    case "restored": {
      // Only from the lobby: a game that started meanwhile is newer.
      if (state.phase !== "idle") return state
      const { game, userId } = action
      const restored = {
        ...state,
        ...noTurnInput,
        gameId: game.gameId,
        result: null,
        endReason: null,
        player1: playerFrom(game.player1),
        player2: playerFrom(game.player2)
      }
      // A game exists from the moment an invite is accepted; it only starts
      // once both players are ready.
      if (!(game.player1.isReady && game.player2.isReady)) {
        const opponent = game.player1.id === userId ? game.player2 : game.player1
        return {
          ...restored,
          phase: "preGame",
          ratingChanges: game.ratingChanges ?? null,
          opponentReady: !!opponent.isReady,
          ratingChange: 0,
          grid: emptyGrid()
        }
      }
      return {
        ...restored,
        ...boardOf(game),
        phase: "inGame",
        lastNewLetterCell: game.lastNewLetterCell,
        lastSubmittedWord: game.lastSubmittedWord,
        startingWord: noWordPlayed(game.gameGrid) ? game.startingWord : "",
        wordDefinitions: game.wordDefinitions,
        messages: game.messages,
        unreadCount: 0,
        chatOpen: false
      }
    }

    case "cell-tapped":
    case "cell-dragged": {
      const selectionState = {
        grid: state.grid,
        selectedCells: state.selectedCells,
        newLetterCell: state.newLetterCell,
        isMyTurn: state.turnPlayerId != null && state.turnPlayerId === action.userId
      }
      const move = action.type === "cell-tapped" ? tapCell : dragOverCell
      const selectedCells = move(selectionState, action.cell)
      // An unchanged selection comes back as the same array: skip the render.
      return selectedCells === state.selectedCells ? state : { ...state, selectedCells, startingWord: "" }
    }

    case "letter-placed": {
      // One letter per turn.
      if (state.newLetterCell) return state
      const value = toBoardLetter(action.letter)
      if (!value) return state
      return {
        ...state,
        grid: withCell(state.grid, action.cell, value),
        newLetterCell: action.cell,
        startingWord: ""
      }
    }

    case "selection-reset": {
      const { newLetterCell } = state
      if (!newLetterCell && state.selectedCells.length === 0) return state
      return {
        ...state,
        ...noTurnInput,
        grid: newLetterCell ? withCell(state.grid, newLetterCell, "") : state.grid
      }
    }

    case "returned-to-lobby":
      return initialGameState

    case "chat-opened":
      return state.chatOpen && state.unreadCount === 0 ? state : { ...state, chatOpen: true, unreadCount: 0 }

    case "chat-closed":
      return state.chatOpen ? { ...state, chatOpen: false } : state

    case "highlight-expired":
      return state.highlightCells.length === 0 ? state : { ...state, highlightCells: [] }

    case "word-error-expired":
      return state.wordError === null ? state : { ...state, wordError: null }
  }
}
