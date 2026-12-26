import { createContext, ReactNode, useCallback, useContext, useEffect, useReducer, useRef, useState } from "react"
import { useLatest } from "@/hooks/use-latest"

import { apiFetch } from "@/api/client"
import { useAuth } from "@/auth/auth-context"
import { letterRejection } from "@/game/alphabet"
import { gameReducer, initialGameState, type GamePhase, type GameResult, type RematchState } from "@/game/game-state"
import type { GamePlayer } from "@/game/players"
import { validateSelection, wordOf } from "@/game/selection"
import { useSocket } from "@/net/socket-context"
import type {
  Cell,
  ChatMessage,
  CurrentGameStateResponse,
  GameEndedPayload,
  GameStartPayload,
  PreGamePayload,
  PublicGame,
  RatingChanges,
  RematchPayload,
  TimerStartPayload,
  TurnExpiredPayload
} from "@contracts/payloads"

// Gameplay state + socket logic, hoisted into a provider so the `pre-game` event
// (which arrives while the user is still on the lobby) is never missed. The
// rules (what each event does to the game) are the pure reducer in
// ./game-state.ts; this provider dispatches to it and keeps the side effects:
// the turn countdown, the highlight and error timeouts, socket emits and the
// restore fetch.

// Payload shapes come from the backend's contract (backend/src/contracts/), so a
// field the server stops sending fails lint here instead of reading undefined.
export type { Cell, ChatMessage, GamePhase, GamePlayer, GameResult, RematchState }

const HIGHLIGHT_MS = 2000
const WORD_ERROR_MS = 3000

interface GameContextValue {
  phase: GamePhase
  gameId: string
  grid: string[][]
  player1: GamePlayer
  player2: GamePlayer
  turnPlayerId: string | null
  isMyTurn: boolean
  opponentReady: boolean
  ratingChanges: RatingChanges | null
  lastNewLetterCell: Cell | null
  highlightCells: Cell[]
  wordDefinitions: Record<string, string>
  remainingTime: number
  result: GameResult | null
  endReason: string | null
  ratingChange: number
  wordError: string | null
  // local turn-building state
  selectedCells: Cell[]
  newLetterCell: Cell | null
  word: string
  lastSubmittedWord: string
  startingWord: string
  // chat
  messages: ChatMessage[]
  unreadCount: number
  chatOpen: boolean
  rematch: RematchState
  // actions
  ready: () => void
  backToLobby: () => void
  selectCell: (row: number, column: number) => void
  dragSelectCell: (row: number, column: number) => void
  placeLetter: (row: number, column: number, letter: string) => void
  resetSelection: () => void
  submit: () => void
  quit: () => void
  returnToLobby: () => void
  sendChat: (message: string) => void
  openChat: () => void
  closeChat: () => void
  offerRematch: () => void
}

const GameContext = createContext<GameContextValue | null>(null)

export function GameProvider({ children }: { children: ReactNode }) {
  const { socket } = useSocket()
  const { currentUserId, refreshUserData } = useAuth()

  const [state, dispatch] = useReducer(gameReducer, initialGameState)
  const { phase, gameId, grid, turnPlayerId, selectedCells, newLetterCell, result } = state
  // The turn countdown is a readout driven by setInterval, not a game rule, so
  // it stays out of the reducer (and out of its tests).
  const [remainingTime, setRemainingTime] = useState(0)

  const isMyTurn = turnPlayerId != null && turnPlayerId === currentUserId
  const word = wordOf(selectedCells, grid)

  // The restore effect is async and checks the phase before fetching.
  const stateRef = useLatest(state)

  // ---- Timers ----
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const errorTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stopTimer = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [])

  const startTimer = useCallback(
    (durationMs: number) => {
      stopTimer()
      let remaining = durationMs
      setRemainingTime(Math.round(remaining / 1000))
      intervalRef.current = setInterval(() => {
        remaining -= 1000
        setRemainingTime(Math.max(0, Math.round(remaining / 1000)))
        if (remaining <= 0) stopTimer()
      }, 1000)
    },
    [stopTimer]
  )

  // The countdown stops when the game on screen ends (a `game-ended` for
  // another game changes nothing, so this doesn't run) and on leaving to the
  // lobby.
  useEffect(() => {
    if (phase === "idle" || result !== null) stopTimer()
  }, [phase, result, stopTimer])

  const showWordError = useCallback((message: string, type: "word-error" | "submit-word-failure") => {
    dispatch({ type, message })
    if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current)
    errorTimeoutRef.current = setTimeout(() => dispatch({ type: "word-error-expired" }), WORD_ERROR_MS)
  }, [])

  // ---- Socket listeners ----
  useEffect(() => {
    if (!socket) return

    const onPreGame = (payload: PreGamePayload) => dispatch({ type: "pre-game", payload })
    const onOpponentReady = () => dispatch({ type: "opponent-ready" })
    const onPreGameCancelled = () => dispatch({ type: "pre-game-cancelled" })
    const onGameStart = (payload: GameStartPayload) => dispatch({ type: "game-start", payload })

    const onGameStateUpdate = (payload: PublicGame) => {
      dispatch({ type: "game-state-update", payload })
      if (payload.lastSubmittedCells.length > 0) {
        if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current)
        highlightTimeoutRef.current = setTimeout(() => dispatch({ type: "highlight-expired" }), HIGHLIGHT_MS)
      }
    }

    const onTimerStart = (data: TimerStartPayload) => startTimer(data.duration)
    const onTurnExpired = (payload: TurnExpiredPayload) => dispatch({ type: "turn-expired", payload })
    const onSubmitWordFailure = (message: string) => showWordError(message, "submit-word-failure")
    const onGameEnded = (payload: GameEndedPayload) => dispatch({ type: "game-ended", payload })
    const onReceiveChatMessage = (message: ChatMessage) => dispatch({ type: "chat-received", message })
    const onRematchOffered = ({ gameId }: RematchPayload) => dispatch({ type: "rematch-offered", gameId })
    const onRematchUnavailable = ({ gameId }: RematchPayload) => dispatch({ type: "rematch-unavailable", gameId })

    socket.on("pre-game", onPreGame)
    socket.on("opponent-ready", onOpponentReady)
    socket.on("pre-game-cancelled", onPreGameCancelled)
    socket.on("game-start", onGameStart)
    socket.on("game-state-update", onGameStateUpdate)
    socket.on("timer-start", onTimerStart)
    socket.on("turn-expired", onTurnExpired)
    socket.on("submit-word-failure", onSubmitWordFailure)
    socket.on("game-ended", onGameEnded)
    socket.on("receive-chat-message", onReceiveChatMessage)
    socket.on("rematch-offered", onRematchOffered)
    socket.on("rematch-unavailable", onRematchUnavailable)

    return () => {
      socket.off("pre-game", onPreGame)
      socket.off("opponent-ready", onOpponentReady)
      socket.off("pre-game-cancelled", onPreGameCancelled)
      socket.off("game-start", onGameStart)
      socket.off("game-state-update", onGameStateUpdate)
      socket.off("timer-start", onTimerStart)
      socket.off("turn-expired", onTurnExpired)
      socket.off("submit-word-failure", onSubmitWordFailure)
      socket.off("game-ended", onGameEnded)
      socket.off("receive-chat-message", onReceiveChatMessage)
      socket.off("rematch-offered", onRematchOffered)
      socket.off("rematch-unavailable", onRematchUnavailable)
    }
  }, [socket, startTimer, showWordError])

  // Clean up timers on unmount.
  useEffect(() => {
    return () => {
      stopTimer()
      if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current)
      if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current)
    }
  }, [stopTimer])

  // ---- Reconnect to a game in progress ----
  // On (re)connect, ask the backend whether this user is in a game and, if so,
  // return to it: the pre-game lobby if both players haven't readied up yet,
  // otherwise the board. Works for guests too (their guest token is the access
  // token, see auth-context). The timer resumes via the `timer-start` the server
  // re-emits on `user-connected`. The reducer ignores the answer if a game
  // started in the meantime.
  useEffect(() => {
    if (!socket || !currentUserId) return

    let cancelled = false
    const restore = async () => {
      if (stateRef.current.phase !== "idle") return
      try {
        const res = await apiFetch("/api/getCurrentGameState", { method: "GET" })
        if (!res.ok) return
        const data: CurrentGameStateResponse = await res.json()
        if (cancelled) return
        dispatch({ type: "restored", game: data.game, userId: currentUserId })
      } catch {
        // no active game / network error — stay in the lobby
      }
    }

    if (socket.connected) restore()
    socket.on("connect", restore)
    return () => {
      cancelled = true
      socket.off("connect", restore)
    }
  }, [socket, currentUserId, stateRef])

  // ---- Selection / letter placement ----
  // The rules live in ./selection.ts, applied by the reducer to the latest
  // state, so a fast drag (many events per render) chains correctly.
  const selectCell = useCallback(
    (row: number, column: number) => dispatch({ type: "cell-tapped", cell: { row, column }, userId: currentUserId }),
    [currentUserId]
  )

  const dragSelectCell = useCallback(
    (row: number, column: number) => dispatch({ type: "cell-dragged", cell: { row, column }, userId: currentUserId }),
    [currentUserId]
  )

  const placeLetter = useCallback(
    (row: number, column: number, letter: string) => {
      const rejection = letterRejection(letter)
      if (rejection) showWordError(rejection, "word-error")
      else dispatch({ type: "letter-placed", cell: { row, column }, letter })
    },
    [showWordError]
  )

  const resetSelection = useCallback(() => dispatch({ type: "selection-reset" }), [])

  // ---- Emitters ----
  const ready = useCallback(() => {
    if (!socket || !gameId || !currentUserId) return
    socket.emit("player-ready", { gameId, playerId: currentUserId })
  }, [socket, gameId, currentUserId])

  const backToLobby = useCallback(() => {
    if (socket && gameId) socket.emit("cancel-pre-game", { gameId })
    dispatch({ type: "left-pre-game" })
  }, [socket, gameId])

  const submit = useCallback(() => {
    if (!socket || !gameId) return
    const error = validateSelection(selectedCells, newLetterCell)
    if (error) {
      showWordError(error, "word-error")
      return
    }
    const updatedGrid = grid.map((r) => [...r])
    selectedCells.forEach((cell, i) => {
      updatedGrid[cell.row][cell.column] = word[i]
    })
    socket.emit("submit-word", {
      gameId,
      selectedCells,
      word,
      gameGrid: updatedGrid,
      newLetterCell
    })
  }, [socket, gameId, showWordError, grid, selectedCells, word, newLetterCell])

  const quit = useCallback(() => {
    if (!socket || !gameId || !currentUserId) return
    socket.emit("quit-game", { gameId, playerId: currentUserId })
  }, [socket, gameId, currentUserId])

  const sendChat = useCallback(
    (message: string) => {
      const trimmed = message.trim()
      if (!socket || !gameId || !currentUserId || !trimmed) return
      socket.emit("send-chat-message", { gameId, message: trimmed, senderId: currentUserId })
    },
    [socket, gameId, currentUserId]
  )

  const openChat = useCallback(() => dispatch({ type: "chat-opened" }), [])
  const closeChat = useCallback(() => dispatch({ type: "chat-closed" }), [])

  // Asks for a rematch, or accepts the opponent's: the same event either way.
  // Once both have, the server sends `pre-game`.
  const offerRematch = useCallback(() => {
    if (!socket || !gameId || result === null) return
    socket.emit("offer-rematch", { gameId })
    dispatch({ type: "rematch-sent" })
  }, [socket, gameId, result])

  const returnToLobby = useCallback(() => {
    // Leaving the result screen takes back any rematch (the opponent is told).
    if (socket && gameId && result !== null) socket.emit("leave-finished-game", { gameId })
    dispatch({ type: "returned-to-lobby" })
    refreshUserData()
  }, [socket, gameId, result, refreshUserData])

  const value: GameContextValue = {
    phase: state.phase,
    gameId: state.gameId,
    grid: state.grid,
    player1: state.player1,
    player2: state.player2,
    turnPlayerId: state.turnPlayerId,
    isMyTurn,
    opponentReady: state.opponentReady,
    ratingChanges: state.ratingChanges,
    lastNewLetterCell: state.lastNewLetterCell,
    highlightCells: state.highlightCells,
    wordDefinitions: state.wordDefinitions,
    remainingTime,
    result: state.result,
    endReason: state.endReason,
    ratingChange: state.ratingChange,
    wordError: state.wordError,
    selectedCells: state.selectedCells,
    newLetterCell: state.newLetterCell,
    word,
    lastSubmittedWord: state.lastSubmittedWord,
    startingWord: state.startingWord,
    messages: state.messages,
    unreadCount: state.unreadCount,
    chatOpen: state.chatOpen,
    rematch: state.rematch,
    ready,
    backToLobby,
    selectCell,
    dragSelectCell,
    placeLetter,
    resetSelection,
    submit,
    quit,
    returnToLobby,
    sendChat,
    openChat,
    closeChat,
    offerRematch
  }

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext)
  if (!ctx) throw new Error("useGame must be used within GameProvider")
  return ctx
}
