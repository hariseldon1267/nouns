import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react"
import { useLatest } from "@/hooks/use-latest"

import { apiFetch } from "@/api/client"
import { useAuth } from "@/auth/auth-context"
import { emptyPlayer, playerFrom, type GamePlayer } from "@/game/players"
import { dragOverCell, tapCell, validateSelection, wordOf } from "@/game/selection"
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
  TimerStartPayload,
  TurnExpiredPayload
} from "@contracts/payloads"

// Gameplay state + socket logic, hoisted into a provider so the `pre-game` event
// (which arrives while the user is still on the lobby) is never missed. Mirrors
// the gameplay portion of frontend/pages/index.tsx — same events, same payloads,
// same client-side word validation — but the Web-Worker timer is replaced with a
// plain setInterval (RN has no Web Workers).

// Payload shapes come from the backend's contract (backend/src/contracts/), so a
// field the server stops sending fails lint here instead of reading undefined.
export type { Cell, ChatMessage, GamePlayer }

export type GamePhase = "idle" | "preGame" | "inGame"
export type GameResult = GameEndedPayload["result"]

const emptyGrid = (): string[][] => Array.from({ length: 5 }, () => Array(5).fill(""))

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
  // chat
  messages: ChatMessage[]
  unreadCount: number
  chatOpen: boolean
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
}

const GameContext = createContext<GameContextValue | null>(null)

export function GameProvider({ children }: { children: ReactNode }) {
  const { socket } = useSocket()
  const { currentUserId, refreshUserData } = useAuth()

  const [phase, setPhase] = useState<GamePhase>("idle")
  const [gameId, setGameId] = useState("")
  const [grid, setGrid] = useState<string[][]>(emptyGrid)
  const [player1, setPlayer1] = useState<GamePlayer>(emptyPlayer)
  const [player2, setPlayer2] = useState<GamePlayer>(emptyPlayer)
  const [turnPlayerId, setTurnPlayerId] = useState<string | null>(null)
  const [opponentReady, setOpponentReady] = useState(false)
  const [ratingChanges, setRatingChanges] = useState<RatingChanges | null>(null)
  const [lastNewLetterCell, setLastNewLetterCell] = useState<Cell | null>(null)
  const [highlightCells, setHighlightCells] = useState<Cell[]>([])
  const [wordDefinitions, setWordDefinitions] = useState<Record<string, string>>({})
  const [remainingTime, setRemainingTime] = useState(0)
  const [result, setResult] = useState<GameResult | null>(null)
  const [endReason, setEndReason] = useState<string | null>(null)
  const [ratingChange, setRatingChange] = useState(0)
  const [wordError, setWordError] = useState<string | null>(null)

  const [selectedCells, setSelectedCells] = useState<Cell[]>([])
  const [newLetterCell, setNewLetterCell] = useState<Cell | null>(null)
  // Last word submitted in the game (server state). Shown in the word box for both
  // players once a turn's selection is cleared — mirrors the web ButtonContainer.
  const [lastSubmittedWord, setLastSubmittedWord] = useState("")

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [chatOpen, setChatOpen] = useState(false)

  const isMyTurn = turnPlayerId != null && turnPlayerId === currentUserId

  // Listeners read these via refs so the socket effect doesn't re-subscribe on
  // every phase/chat-open change.
  const phaseRef = useLatest(phase)
  const chatOpenRef = useLatest(chatOpen)
  const gameIdRef = useLatest(gameId)

  // ---- Timer (replaces the Web-Worker countdown) ----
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

  const resetTurnInput = useCallback(() => {
    setSelectedCells([])
    setNewLetterCell(null)
  }, [])

  // ---- Socket listeners ----
  useEffect(() => {
    if (!socket) return

    const onPreGame = (data: PreGamePayload) => {
      setGameId(data.gameId)
      setPlayer1(playerFrom(data.player1))
      setPlayer2(playerFrom(data.player2))
      setRatingChanges(data.ratingChanges)
      setOpponentReady(false)
      setResult(null)
      setEndReason(null)
      setRatingChange(0)
      setGrid(emptyGrid())
      resetTurnInput()
      setPhase("preGame")
    }

    const onOpponentReady = () => setOpponentReady(true)

    const onPreGameCancelled = () => {
      stopTimer()
      setPhase("idle")
      setGameId("")
      setOpponentReady(false)
    }

    const onGameStart = (data: GameStartPayload) => {
      const g = data.gameData
      setGameId(data.gameId)
      setGrid(g.gameGrid)
      setTurnPlayerId(g.turn)
      setPlayer1(playerFrom(g.player1))
      setPlayer2(playerFrom(g.player2))
      setLastNewLetterCell(null)
      setLastSubmittedWord("")
      setHighlightCells([])
      setWordDefinitions({})
      setMessages([])
      setUnreadCount(0)
      setChatOpen(false)
      resetTurnInput()
      setPhase("inGame")
    }

    const onGameStateUpdate = (game: PublicGame) => {
      setGrid(game.gameGrid)
      setTurnPlayerId(game.turn)
      setPlayer1(playerFrom(game.player1))
      setPlayer2(playerFrom(game.player2))
      setLastNewLetterCell(game.lastNewLetterCell)
      setLastSubmittedWord(game.lastSubmittedWord)
      setWordDefinitions(game.wordDefinitions)
      // Restore chat history on reconnect (the server includes it).
      setMessages(game.messages)
      resetTurnInput()

      const cells = game.lastSubmittedCells
      if (cells.length > 0) {
        setHighlightCells(cells)
        if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current)
        highlightTimeoutRef.current = setTimeout(() => setHighlightCells([]), 2000)
      } else {
        setHighlightCells([])
      }
    }

    const onTimerStart = (data: TimerStartPayload) => startTimer(data.duration)

    const onTurnExpired = (data: TurnExpiredPayload) => {
      setTurnPlayerId(data.turn)
      resetTurnInput()
    }

    const onSubmitWordFailure = (message: string) => {
      setWordError(message)
      if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current)
      errorTimeoutRef.current = setTimeout(() => setWordError(null), 3000)
    }

    const onGameEnded = (data: GameEndedPayload) => {
      // The server sends a result again after a reconnect, in case it was
      // missed; only the game on screen takes it (not one already left).
      if (data.gameId !== gameIdRef.current) return
      stopTimer()
      setResult(data.result)
      setEndReason(data.reason ?? null)
      setRatingChange(data.ratingChange)
      setMessages([])
      setUnreadCount(0)
      setChatOpen(false)
    }

    const onReceiveChatMessage = (chatMessage: ChatMessage) => {
      setMessages((prev) => [...prev, chatMessage])
      if (!chatOpenRef.current) setUnreadCount((n) => n + 1)
    }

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
    }
  }, [socket, startTimer, stopTimer, resetTurnInput, chatOpenRef, gameIdRef])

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
  // re-emits on `user-connected`.
  useEffect(() => {
    if (!socket || !currentUserId) return

    let cancelled = false
    const restore = async () => {
      if (phaseRef.current !== "idle") return
      try {
        const res = await apiFetch("/api/getCurrentGameState", { method: "GET" })
        if (!res.ok) return
        const data: CurrentGameStateResponse = await res.json()
        if (cancelled || phaseRef.current !== "idle") return
        const game = data.game
        setGameId(game.gameId)
        setResult(null)
        setEndReason(null)

        // A game exists from the moment an invite is accepted; it only starts
        // once both players are ready.
        if (!(game.player1.isReady && game.player2.isReady)) {
          const opponent = game.player1.id === currentUserId ? game.player2 : game.player1
          setPlayer1(playerFrom(game.player1))
          setPlayer2(playerFrom(game.player2))
          setRatingChanges(game.ratingChanges ?? null)
          setOpponentReady(!!opponent.isReady)
          setRatingChange(0)
          setGrid(emptyGrid())
          resetTurnInput()
          setPhase("preGame")
          return
        }

        setGrid(game.gameGrid)
        setTurnPlayerId(game.turn)
        setPlayer1(playerFrom(game.player1))
        setPlayer2(playerFrom(game.player2))
        setLastNewLetterCell(game.lastNewLetterCell)
        setLastSubmittedWord(game.lastSubmittedWord)
        setWordDefinitions(game.wordDefinitions)
        setMessages(game.messages)
        setUnreadCount(0)
        setChatOpen(false)
        resetTurnInput()
        setPhase("inGame")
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
  }, [socket, currentUserId, resetTurnInput, phaseRef])

  // ---- Selection / letter placement ----
  // The rules live in ./selection.ts. `word` is derived from the selected path,
  // so the tap and drag handlers only change selectedCells (a drag fires many
  // updates between renders, which would otherwise risk a stale `word`).
  const word = wordOf(selectedCells, grid)

  const selectCell = useCallback(
    (row: number, column: number) => {
      setSelectedCells(tapCell({ grid, selectedCells, newLetterCell, isMyTurn }, { row, column }))
    },
    [grid, selectedCells, newLetterCell, isMyTurn]
  )

  // Drag-to-select: called as the finger passes over each cell. A functional
  // update, so a fast drag (many events per render) chains correctly; an
  // unchanged selection comes back as the same array, which React skips.
  const dragSelectCell = useCallback(
    (row: number, column: number) => {
      setSelectedCells((prev) => dragOverCell({ grid, selectedCells: prev, newLetterCell, isMyTurn }, { row, column }))
    },
    [grid, newLetterCell, isMyTurn]
  )

  const placeLetter = useCallback(
    (row: number, column: number, letter: string) => {
      if (newLetterCell) return
      const value = letter.toUpperCase().slice(0, 1)
      if (!value) return
      setGrid((prev) => {
        const next = prev.map((r) => [...r])
        next[row][column] = value
        return next
      })
      setNewLetterCell({ row, column })
    },
    [newLetterCell]
  )

  const resetSelection = useCallback(() => {
    if (newLetterCell) {
      setGrid((prev) => {
        const next = prev.map((r) => [...r])
        next[newLetterCell.row][newLetterCell.column] = ""
        return next
      })
    }
    resetTurnInput()
  }, [newLetterCell, resetTurnInput])

  const showError = useCallback((message: string) => {
    setWordError(message)
    if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current)
    errorTimeoutRef.current = setTimeout(() => setWordError(null), 3000)
  }, [])

  // ---- Emitters ----
  const ready = useCallback(() => {
    if (!socket || !gameId || !currentUserId) return
    socket.emit("player-ready", { gameId, playerId: currentUserId })
  }, [socket, gameId, currentUserId])

  const backToLobby = useCallback(() => {
    if (socket && gameId) socket.emit("cancel-pre-game", { gameId })
    stopTimer()
    setPhase("idle")
    setGameId("")
    setOpponentReady(false)
  }, [socket, gameId, stopTimer])

  const submit = useCallback(() => {
    if (!socket || !gameId) return
    const error = validateSelection(selectedCells, newLetterCell)
    if (error) {
      showError(error)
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
  }, [socket, gameId, showError, grid, selectedCells, word, newLetterCell])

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

  const openChat = useCallback(() => {
    setChatOpen(true)
    setUnreadCount(0)
  }, [])

  const closeChat = useCallback(() => setChatOpen(false), [])

  const returnToLobby = useCallback(() => {
    stopTimer()
    setPhase("idle")
    setGameId("")
    setGrid(emptyGrid())
    setPlayer1(emptyPlayer())
    setPlayer2(emptyPlayer())
    setTurnPlayerId(null)
    setOpponentReady(false)
    setResult(null)
    setEndReason(null)
    setRatingChange(0)
    setLastNewLetterCell(null)
    setLastSubmittedWord("")
    setHighlightCells([])
    setWordDefinitions({})
    setMessages([])
    setUnreadCount(0)
    setChatOpen(false)
    resetTurnInput()
    refreshUserData()
  }, [stopTimer, resetTurnInput, refreshUserData])

  const value: GameContextValue = {
    phase,
    gameId,
    grid,
    player1,
    player2,
    turnPlayerId,
    isMyTurn,
    opponentReady,
    ratingChanges,
    lastNewLetterCell,
    highlightCells,
    wordDefinitions,
    remainingTime,
    result,
    endReason,
    ratingChange,
    wordError,
    selectedCells,
    newLetterCell,
    word,
    lastSubmittedWord,
    messages,
    unreadCount,
    chatOpen,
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
    closeChat
  }

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext)
  if (!ctx) throw new Error("useGame must be used within GameProvider")
  return ctx
}
