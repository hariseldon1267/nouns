import React, { FunctionComponent, useState, useEffect, useRef } from "react"
import Link from "next/link"
import Lobby from "../components/Lobby"
import PreGame from "../components/PreGame"
import GameGrid from "../components/GameGrid"
import ButtonContainer from "../components/ButtonContainer"
import SubmittedWords from "../components/SubmittedWords"
import { useRouter } from "next/router"
import { User } from "../types/user"
import { io, Socket } from "socket.io-client"
import { getGuestData, createGuest, updateGuestStats, isGuest as checkIsGuest, clearGuestData } from "../utils/guestStorage"
import { countryCodeToFlag } from "../utils/countryUtils"
import { apiFetch, refresh as refreshToken, logout as apiLogout, getAccessToken, getGuestToken } from "../utils/apiClient"
// const TimerWorker = require("/workers/timerWorker.worker.js").default

const baseUrl = process.env.NODE_ENV === "production" ? "" : "http://localhost:4000"

const gridArray = Array.from({ length: 5 }, () => Array(5).fill(""))

interface ChatMessage {
  senderId: string
  senderEmail: string
  message: string
  timestamp: number
}

const HomePage: FunctionComponent = () => {
  const router = useRouter()

  const [socket, setSocket] = useState<Socket | null>(null)
  const [waitingForResponse, setWaitingForResponse] = useState({})
  const [receivedInvites, setReceivedInvites] = useState({})
  const [opponentReady, setOpponentReady] = useState(false)

  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isGuest, setIsGuest] = useState(false)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [player1Id, setPlayer1Id] = useState<string | null>(null)
  const [player2Id, setPlayer2Id] = useState<string | null>(null)

  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null)
  const [currentUserStats, setCurrentUserStats] = useState<{ rating: number; wins: number; losses: number; draws: number }>({
    rating: 1000, wins: 0, losses: 0, draws: 0
  })
  const [gamePhase, setGamePhase] = useState("lobby") // 'lobby', 'preGame', 'inGame'
  const [onlineUsers, setOnlineUsers] = useState<User[]>([])
  const [showQuitConfirmation, setShowQuitConfirmation] = useState(false)
  const [gameId, setGameId] = useState("")
  const [isMyTurn, setIsMyTurn] = useState(false)
  const [turnPlayerId, setTurnPlayerId] = useState<string | null>(null)

  const [selectedCells, setSelectedCells] = useState<{ row: number; column: number }[]>([])
  const [populatedCell, setPopulatedCell] = useState<{ row: number; column: number } | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  const [gameGrid, setGameGrid] = useState(gridArray)
  const [word, setWord] = useState("")
  const [lastSubmittedWord, setLastSubmittedWord] = useState("")
  const [lastSubmittedCells, setLastSubmittedCells] = useState<{ row: number; column: number }[]>([])
  const [lastNewLetterCell, setLastNewLetterCell] = useState<{ row: number; column: number } | null>(null)
  const [highlightWordCells, setHighlightWordCells] = useState<{ row: number; column: number }[]>([])

  const [player1Score, setPlayer1Score] = useState(0)
  const [player2Score, setPlayer2Score] = useState(0)

  const [player1Email, setPlayer1Email] = useState("")
  const [player2Email, setPlayer2Email] = useState("")

  const [player1Rating, setPlayer1Rating] = useState(1000)
  const [player2Rating, setPlayer2Rating] = useState(1000)
  const [player1Country, setPlayer1Country] = useState<string | null>(null)
  const [player2Country, setPlayer2Country] = useState<string | null>(null)
  const [currentUserCountry, setCurrentUserCountry] = useState<string | null>(null)
  const [ratingChanges, setRatingChanges] = useState<any>(null)

  const [player1Words, setPlayer1Words] = useState<string[]>([])
  const [wordDefinitions, setWordDefinitions] = useState<Record<string, string>>({})
  const [player2Words, setPlayer2Words] = useState<string[]>([])

  const [gameResult, setGameResult] = useState<string | null>(null)
  const [gameEndReason, setGameEndReason] = useState<string | null>(null)
  const [ratingChange, setRatingChange] = useState<number>(0)
  const [wordError, setWordError] = useState<string | null>(null)

  const [isSearching, setIsSearching] = useState(false)

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatOpen, setChatOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [messageInput, setMessageInput] = useState("")

  const [remainingTime, setRemainingTime] = useState(0)
  const timerWorkerRef = useRef<Worker | null>(null)

  // Authentication
  useEffect(() => {
    // Silently mint an access token from the refresh cookie (set at login). A
    // returned token means a valid registered-user session.
    refreshToken()
      .then((token) => {
        if (token) {
          // User is logged in as registered user
          setIsAuthenticated(true)
          setIsGuest(false)
          // Clear any leftover guest data
          const guestData = getGuestData()
          if (guestData) {
            clearGuestData()
          }
        } else {
          // Not authenticated as registered user, check for guest
          const guestData = getGuestData()
          if (guestData) {
            setIsGuest(true)
            setIsAuthenticated(true)
            setCurrentUserId(guestData.guestId)
            setCurrentUserEmail(`Guest-${guestData.guestId.slice(-6)}`)
          } else {
            router.push("/login")
          }
        }
      })
      .catch((error) => console.error("Failed to fetch authentication status:", error))
  }, [])

  // Fetch current user data including stats
  const fetchUserData = () => {
    if (isGuest) {
      const guestData = getGuestData()
      if (guestData) {
        setCurrentUserStats({
          rating: guestData.rating,
          wins: guestData.wins,
          losses: guestData.losses,
          draws: guestData.draws
        })
      }
      return
    }

    apiFetch("/api/currentUserData", { method: "GET" })
      .then((res) => res.json())
      .then((data) => {
        setCurrentUserId(data.userId)
        setCurrentUserEmail(data.userName || data.email)
        setCurrentUserStats({
          rating: data.rating || 1000,
          wins: data.wins || 0,
          losses: data.losses || 0,
          draws: data.draws || 0
        })
        setCurrentUserCountry(data.country || null)
      })
      .catch((error) => console.error("Failed to fetch user data:", error))
  }

  // Get current user on mount
  useEffect(() => {
    if (isGuest || !isAuthenticated) return
    fetchUserData()
  }, [isGuest, isAuthenticated])

  // Get online users (only after authentication is complete)
  useEffect(() => {
    if (!isAuthenticated) return

    console.log("[ONLINE USERS] Fetching initial online users list")
    apiFetch("/api/getOnlineUsers", { method: "GET" })
      .then((res) => res.json())
      .then((data) => {
        console.log("[ONLINE USERS] Initial fetch result:", data)
        setOnlineUsers(data.onlineUsers || [])
      })
      .catch((error) => console.error("Failed to fetch online users:", error))
  }, [isAuthenticated])

  // Get current game state
  useEffect(() => {
    if (isAuthenticated) {
      console.log("Fetching current game state...")

      apiFetch("/api/getCurrentGameState", { method: "GET" })
        .then((res) => {
          console.log("Received response from /api/getCurrentGameState:", res)
          return res.json()
        })
        .then((data) => {
          console.log("Parsed JSON data from /api/getCurrentGameState:", data)

          if (data.game) {
            const game = data.game
            setGameId(game.gameId)
            console.log("Game ID set to:", game.gameId) // Log gameId

            setGamePhase("inGame") // Assume the game is in progress
            setGameGrid(game.gameGrid)
            setIsMyTurn(game.turn === currentUserId)
            setPlayer1Email(game.player1.userName || game.player1.email)
            setPlayer2Email(game.player2.userName || game.player2.email)
            setPlayer1Score(game.player1.score)
            setPlayer2Score(game.player2.score)
            setPlayer1Words(game.player1.words)
            setPlayer2Words(game.player2.words)
            setPlayer1Id(game.player1.id)
            setPlayer2Id(game.player2.id)
            setPlayer1Country(game.player1.country || null)
            setPlayer2Country(game.player2.country || null)
            setTurnPlayerId(game.turn)
          } else {
            console.error("No game found in response:", data)
          }
        })
        .catch((error) => console.error("Failed to fetch current game state:", error))
    }
  }, [isAuthenticated, currentUserId])

  // IDK what this is
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("debug", "socket.io-client:socket")
    }
  }, [])

  // Game end
  useEffect(() => {
    if (socket) {
      socket.on("game-ended", (data) => {
        console.log("Game ended:", data)
        setGameResult(data.result)
        setGameEndReason(data.reason || null)
        setRatingChange(data.ratingChange || 0)

        // Update guest stats if guest
        if (isGuest) {
          const guestData = getGuestData()
          if (guestData) {
            const updates: any = { rating: guestData.rating + (data.ratingChange || 0) }

            if (data.result === 'win') updates.wins = guestData.wins + 1
            else if (data.result === 'lose') updates.losses = guestData.losses + 1
            else updates.draws = guestData.draws + 1

            updateGuestStats(updates)
            console.log('Updated guest stats:', updates)
          }
        }

        // Stop the timer
        if (timerWorkerRef.current) {
          timerWorkerRef.current.postMessage({ type: "stop" })
        }

        // Clear chat
        setChatMessages([])
        setUnreadCount(0)
        setChatOpen(false)

        // Stay on game screen - modal will show the result
        // gameResult being set will trigger the end-game modal
      })

      return () => {
        socket.off("game-ended")
      }
    }
  }, [socket])

  // Timer Worker
  useEffect(() => {
    if (typeof window !== "undefined") {
      // Load the worker from the public directory
      timerWorkerRef.current = new Worker("/timerWorker.worker.js")

      timerWorkerRef.current.onmessage = (event) => {
        setRemainingTime(event.data / 1000) // Convert milliseconds to seconds
      }
    }

    return () => {
      if (timerWorkerRef.current) {
        timerWorkerRef.current.terminate()
      }
    }
  }, [])

  // ========== SOCKET LISTENERS ========== //
  useEffect(() => {
    if (isAuthenticated) {
      // Provide the auth token on every (re)connect. Registered users send their
      // access token (refreshed if expired); guests send a minted guest token.
      const newSocket = io(baseUrl, {
        auth: async (cb: (data: { token: string | null }) => void) => {
          if (isGuest) {
            const guestData = getGuestData()
            const token = guestData ? await getGuestToken(guestData.guestId) : null
            cb({ token })
          } else {
            let token = getAccessToken()
            if (!token) {
              token = await refreshToken()
            }
            cb({ token })
          }
        }
      })
      setSocket(newSocket)

      newSocket.on("connect", () => {
        console.log(`Socket connected with ID: ${newSocket.id}`)
        console.log(`[TIMER DEBUG] Timer worker available: ${!!timerWorkerRef.current}`)
        if (currentUserId) {
          // Send rating for guests
          if (isGuest) {
            const guestData = getGuestData()
            const rating = guestData?.rating || 1000
            newSocket.emit("user-connected", { userId: currentUserId, rating })
            console.log(`Emitted 'user-connected' for guest ID: ${currentUserId}, rating: ${rating}`)
          } else {
            newSocket.emit("user-connected", currentUserId)
            console.log(`Emitted 'user-connected' for user ID: ${currentUserId}`)
          }

          // Fetch the current user's email
          apiFetch("/api/currentUserData", { method: "GET" })
            .then((response) => response.json())
            .then((data) => {
              console.log(`Current user's email: ${data.email}`)
            })
            .catch((error) => console.error("Error fetching user details:", error))
        }
      })

      newSocket.on("receive-invite", (data) => {
        console.log(`Received an invitation from ${data.fromUserName} with data:`, data)
        handleReceiveInvite(data.fromUserId)
      })

      newSocket.on("invite-cancelled", (data) => {
        console.log(`Invite from ${data.fromUserId} was cancelled`)
        setReceivedInvites((prev) => ({ ...prev, [data.fromUserId]: false }))
      })

      newSocket.on("accept-invite-failure", (data) => {
        console.log(`Failed to accept invite:`, data.message)
        // The invite was likely cancelled, so clear the received invite state
        setReceivedInvites({})
      })

      newSocket.on("sent-invites", (data) => {
        console.log(`Restoring sent invites:`, data)
        const newWaitingState: { [key: string]: boolean } = {}
        data.sentInviteUserIds.forEach((userId: string) => {
          newWaitingState[userId] = true
        })
        setWaitingForResponse(newWaitingState)
      })

      newSocket.on("online-users-update", (data) => {
        console.log(`[ONLINE USERS] Received update:`, data)
        console.log(`[ONLINE USERS] Count:`, data.onlineUsers?.length || 0)
        console.log(`[ONLINE USERS] Users:`, data.onlineUsers?.map((u: any) => ({ id: u._id, email: u.email })))
        setOnlineUsers(data.onlineUsers)
      })

      newSocket.on("player-entered-game", (data) => {
        console.log(`Player ${data.playerId} entered game, cleaning up invite states`)
        // Clear any waiting or received invite states for this player
        setWaitingForResponse((prev) => {
          const newState: { [key: string]: boolean } = { ...prev }
          delete newState[data.playerId]
          return newState
        })
        setReceivedInvites((prev) => {
          const newState: { [key: string]: boolean } = { ...prev }
          delete newState[data.playerId]
          return newState
        })
      })

      newSocket.on("pre-game", (data) => {
        console.log(`Pre game with ${data.opponentUserName}`)
        console.log(data)
        setIsSearching(false)
        setGameId(data.gameId)
        setGamePhase("preGame")
        setPlayer1Id(data.player1.id)
        setPlayer2Id(data.player2.id)
        setPlayer1Email(data.player1.userName || data.player1.email)
        setPlayer2Email(data.player2.userName || data.player2.email)
        setPlayer1Rating(data.player1.rating)
        setPlayer2Rating(data.player2.rating)
        setPlayer1Country(data.player1.country || null)
        setPlayer2Country(data.player2.country || null)
        setRatingChanges(data.ratingChanges)
        console.log(data)
        console.log(currentUserId)
        console.log("Game ID on pre-game: ", data.gameId)
      })

      newSocket.on("opponent-ready", () => {
        setOpponentReady(true)
      })

      newSocket.on("pre-game-cancelled", () => {
        console.log("Opponent has cancelled the pre-game")
        // Reset to lobby state
        setGamePhase("lobby")
        setGameId("")
        setOpponentReady(false)
        setPlayer1Email("")
        setPlayer2Email("")
        setPlayer1Id(null)
        setPlayer2Id(null)
        setPlayer1Country(null)
        setPlayer2Country(null)
        setWaitingForResponse({})
        setReceivedInvites({})
      })

      newSocket.on("game-start", (data) => {
        console.log(`Game starting with ID: ${data.gameId} on socket: ${newSocket.id}`)
        setGameId(data.gameId)
        setGamePhase("inGame")
        setGameGrid(data.gameData.gameGrid)
        setIsMyTurn(data.gameData.turn === currentUserId)
        setTurnPlayerId(data.gameData.turn)
        setPlayer1Id(data.gameData.player1.id)
        setPlayer2Id(data.gameData.player2.id)
        setPlayer1Email(data.gameData.player1.userName || data.gameData.player1.email)
        setPlayer2Email(data.gameData.player2.userName || data.gameData.player2.email)
        setPlayer1Country(data.gameData.player1.country || null)
        setPlayer2Country(data.gameData.player2.country || null)
        setPlayer1Score(data.gameData.player1.score)
        setPlayer2Score(data.gameData.player2.score)
        setPlayer1Words(data.gameData.player1.words)
        setPlayer2Words(data.gameData.player2.words)
        setChatMessages([])
        setUnreadCount(0)
        setChatOpen(false)
        console.log("Is it my turn?", isMyTurn)
        console.log("current turn from BE ", data.gameData.turn)
        console.log("current turn from FE ", currentUserId)
        console.log("Game ID on game-start: ", data.gameId)
      })

      newSocket.on("game-state-update", (game) => {
        console.log("Game state update received:", game)
        setGameGrid(game.gameGrid)
        setPopulatedCell(null)
        setSelectedCells([])
        setIsMyTurn(game.turn === currentUserId)
        setTurnPlayerId(game.turn)
        console.log("Is it my turn?", isMyTurn)
        setPlayer1Score(game.player1.score)
        setPlayer2Score(game.player2.score)
        setWord("")
        setLastSubmittedWord(game.lastSubmittedWord || "")
        setLastSubmittedCells(game.lastSubmittedCells || [])
        setLastNewLetterCell(game.lastNewLetterCell || null)
        setPlayer1Words(game.player1.words) // Update player1's submitted words
        setPlayer2Words(game.player2.words) // Update player2's submitted words
        setWordDefinitions(game.wordDefinitions || {})
        setPlayer1Id(game.player1.id) // Ensure player1Id is set
        setPlayer2Id(game.player2.id) // Ensure player2Id is set
        setPlayer1Country(game.player1.country || null)
        setPlayer2Country(game.player2.country || null)

        // Temporarily highlight the submitted word cells
        if (game.lastSubmittedCells && game.lastSubmittedCells.length > 0) {
          setHighlightWordCells(game.lastSubmittedCells)
          setTimeout(() => setHighlightWordCells([]), 2000)
        }

        // Restore chat messages if they exist (reconnection scenario)
        if (game.messages) {
          setChatMessages(game.messages)
        }

        console.log("Updated Game State:", game)
      })


      // Timer events
      const startTimer = (duration: number) => {
        if (timerWorkerRef.current) {
          timerWorkerRef.current.postMessage({ type: "start", duration })
        }
      }

      newSocket.on("timer-start", (data: { duration: number }) => {
        console.log(`[TIMER DEBUG] Timer started with duration: ${data.duration}ms`)

        if (timerWorkerRef.current) {
          timerWorkerRef.current.postMessage({ type: "stop" }) // Stop any previous timers
          timerWorkerRef.current.postMessage({ type: "start", duration: data.duration }) // Start new timer
          console.log(`[TIMER DEBUG] Sent timer commands to worker: stop + start(${data.duration})`)
        } else {
          console.log(`[TIMER DEBUG] Timer worker not available!`)
        }

        startTimer(data.duration)
      })

      newSocket.on("turn-expired", (data) => {
        console.log(`Turn expired. Current turn: ${data.turn}`)
        setIsMyTurn(data.turn === currentUserId)

        if (timerWorkerRef.current) {
          timerWorkerRef.current.postMessage({ type: "stop" })
        }
      })

      newSocket.on("submit-word-failure", (errorMessage: string) => {
        console.log("Word submission failed:", errorMessage)
        setWordError(errorMessage)
        setTimeout(() => setWordError(null), 3000)
      })

      newSocket.on("receive-chat-message", (chatMessage: ChatMessage) => {
        setChatMessages((prev) => [...prev, chatMessage])
        setChatOpen((isOpen) => {
          if (!isOpen) {
            setUnreadCount((count) => count + 1)
          }
          return isOpen
        })
      })

      newSocket.on("find-match-cancelled", () => {
        setIsSearching(false)
      })

      newSocket.on("searching-for-match", () => {
        setIsSearching(true)
      })

      return () => {
        newSocket.off("connect")
        newSocket.off("receive-invite")
        newSocket.off("invite-cancelled")
        newSocket.off("accept-invite-failure")
        newSocket.off("sent-invites")
        newSocket.off("online-users-update")
        newSocket.off("player-entered-game")
        newSocket.off("opponent-ready")
        newSocket.off("pre-game-cancelled")
        newSocket.off("game-start")
        newSocket.off("game-state-update")
        newSocket.off("timer-start")
        newSocket.off("turn-expired")
        newSocket.off("timer-update")
        newSocket.off("submit-word-failure")
        newSocket.off("receive-chat-message")
        newSocket.off("find-match-cancelled")
        newSocket.off("searching-for-match")
        if (timerWorkerRef.current) {
          timerWorkerRef.current.postMessage({ type: "stop" })
        }
        newSocket.close()
      }
    }
  }, [isAuthenticated, currentUserId])

  useEffect(() => {
    console.log("Remaining time updated:", remainingTime)
    console.log("Game ID updated: ", gameId)
  }, [gameId])

  // ========== SOCKET EMITTERS ========== //
  const handleInvite = (userId: string) => {
    console.log("Emitting send-invite event with data:", { toUserId: userId, fromUserId: currentUserId })
    setWaitingForResponse((prev) => ({ ...prev, [userId]: true }))
    if (socket && currentUserId) {
      socket.emit("send-invite", {
        toUserId: userId,
        //toUserEmail:
        fromUserId: currentUserId
        // fromUserEmail:
      })
    }
  }

  const handleReceiveInvite = (fromUserId: string) => {
    setReceivedInvites((prev) => ({ ...prev, [fromUserId]: true }))
  }

  const handleAcceptInvite = (userId: string) => {
    if (socket && currentUserId) {
      socket.emit("accept-invite", { fromUserId: userId, toUserId: currentUserId })
    }
    // Reset the states as necessary
    setWaitingForResponse((prev) => ({ ...prev, [userId]: false }))
    setReceivedInvites((prev) => ({ ...prev, [userId]: false }))
  }

  const handleCancelInvite = (userId: string) => {
    if (socket && currentUserId) {
      socket.emit("cancel-invite", { fromUserId: currentUserId, toUserId: userId })
    }
    setWaitingForResponse((prev) => ({ ...prev, [userId]: false }))
  }

  const handleFindMatch = () => {
    if (socket && currentUserId) {
      socket.emit("find-match", { userId: currentUserId })
      setIsSearching(true)
    }
  }

  const handleCancelFindMatch = () => {
    if (socket && currentUserId) {
      socket.emit("cancel-find-match", { userId: currentUserId })
      setIsSearching(false)
    }
  }

  const handleReady = () => {
    if (!gameId || !currentUserId) {
      console.log("gameId is " + gameId + " , currentUserId id " + currentUserId)
      console.error("Game ID or User ID is missing.")
      return
    }
    socket?.emit("player-ready", { gameId, playerId: currentUserId })
  }

  const handleBackToLobby = () => {
    // Emit cancel pre-game event to notify backend and opponent
    if (socket && gameId) {
      socket.emit("cancel-pre-game", { gameId })
    }
    
    // Reset game states and return to lobby
    setGamePhase("lobby")
    setGameId("")
    setOpponentReady(false)
    setPlayer1Email("")
    setPlayer2Email("")
    setPlayer1Id(null)
    setPlayer2Id(null)
    setPlayer1Country(null)
    setPlayer2Country(null)
    setWaitingForResponse({})
    setReceivedInvites({})
  }

  const handleSubmit = () => {
    if (!socket) {
      console.error("Socket not initialized")
      return
    }

    if (!gameId) {
      console.error("Game ID is not set")
      return
    }

    const validationResult = validateWord(selectedCells)

    if (validationResult.isValid) {
      const updatedGameGrid = [...gameGrid]
      selectedCells.forEach((selectedCell, i) => {
        updatedGameGrid[selectedCell.row][selectedCell.column] = word[i]
      })

      const payload = { gameId, selectedCells, word, gameGrid: updatedGameGrid, newLetterCell: populatedCell }

      console.log("Submitting word with payload:", payload)
      socket.emit("submit-word", payload)
      console.log("Expecting timer to reset after word submission")
    } else {
      // Show error message using the same pattern as server errors
      setWordError(validationResult.error || "Invalid word")
      setTimeout(() => setWordError(null), 3000)
      console.log("Invalid word:", validationResult.error)
    }
  }

  const handleQuitGame = () => {
    // Show confirmation modal instead of immediately quitting
    setShowQuitConfirmation(true)
  }

  const confirmQuit = () => {
    // Actually quit the game
    console.log("Quit game clicked - gameId:", gameId, "playerId:", currentUserId, "socket:", !!socket)
    if (socket && gameId && currentUserId) {
      socket.emit("quit-game", { gameId, playerId: currentUserId })
      console.log("Quit event emitted successfully")
    } else {
      console.error("Cannot quit - missing required data:", { socket: !!socket, gameId, currentUserId })
    }
    setShowQuitConfirmation(false)
  }

  const cancelQuit = () => {
    // Just hide the confirmation modal and continue playing
    setShowQuitConfirmation(false)
  }

  const handleDebugFillGrid = () => {
    if (socket && gameId) {
      console.log("DEBUG: Filling grid...")
      socket.emit("debug-fill-grid", { gameId })
    }
  }

  const handleReturnToLobby = () => {
    // Reset game state and return to lobby after game ends
    // NOTE: We keep receivedInvites and waitingForResponse because
    // invites may have been sent while player was viewing the game end modal
    setGamePhase("lobby")
    setGameId("")
    setIsMyTurn(false)
    setGameGrid(gridArray)
    setSelectedCells([])
    setPopulatedCell(null)
    setWord("")
    setLastSubmittedWord("")
    setPlayer1Score(0)
    setPlayer2Score(0)
    setPlayer1Words([])
    setPlayer2Words([])
    setPlayer1Email("")
    setPlayer2Email("")
    setPlayer1Id(null)
    setPlayer2Id(null)
    setPlayer1Country(null)
    setPlayer2Country(null)
    setOpponentReady(false)
    setGameResult(null)
    setGameEndReason(null)
    setRatingChange(0)
    // Refresh user stats after game
    fetchUserData()
  }

  const sendChatMessage = () => {
    if (!messageInput.trim() || !socket || !gameId || !currentUserId) return

    socket.emit("send-chat-message", {
      gameId,
      message: messageInput,
      senderId: currentUserId
    })

    setMessageInput("")
  }

  const toggleChat = () => {
    setChatOpen(!chatOpen)
    if (!chatOpen) {
      // Opening chat - clear unread count
      setUnreadCount(0)
    }
  }

  // NON SOCKET

  const handleCellClick = (row: number, column: number) => {
    // Only allow cell clicks when it's the player's turn
    if (!isMyTurn) {
      return
    }

    const clickedCell = { row, column }

    // Check if the clicked cell is populated or a neighboring cell of the last selected cell
    const isPopulatedCell = gameGrid[row][column] !== ""
    const lastSelectedCell = selectedCells[selectedCells.length - 1]
    const isNeighboringCell =
      lastSelectedCell &&
      ((Math.abs(lastSelectedCell.row - row) <= 1 && lastSelectedCell.column === column) ||
        (Math.abs(lastSelectedCell.column - column) <= 1 && lastSelectedCell.row === row))

    if (isPopulatedCell && (selectedCells.length === 0 || isNeighboringCell)) {
      const isAlreadySelected = selectedCells.some(
        (selectedCell) => selectedCell.row === row && selectedCell.column === column
      )

      if (!isAlreadySelected) {
        const updatedSelectedCells = [...selectedCells, clickedCell]
        setSelectedCells(updatedSelectedCells)

        // Update the word being formed based on the selected cells
        const updatedWord = updatedSelectedCells.map((cell) => gameGrid[cell.row][cell.column]).join("")
        setWord(updatedWord)
      }
    }
  }

  // Helper function to check if a cell can be selected
  const canSelectCell = (row: number, column: number) => {
    if (!isMyTurn) return false
    
    const isPopulatedCell = gameGrid[row][column] !== ""
    if (!isPopulatedCell) return false
    
    if (selectedCells.length === 0) return true
    
    const lastSelectedCell = selectedCells[selectedCells.length - 1]
    const isNeighboringCell = 
      lastSelectedCell &&
      ((Math.abs(lastSelectedCell.row - row) <= 1 && lastSelectedCell.column === column) ||
        (Math.abs(lastSelectedCell.column - column) <= 1 && lastSelectedCell.row === row))
    
    return isNeighboringCell
  }

  // Add a cell to selection
  const addCellToSelection = (row: number, column: number) => {
    const isAlreadySelected = selectedCells.some(
      (selectedCell) => selectedCell.row === row && selectedCell.column === column
    )
    
    if (!isAlreadySelected && canSelectCell(row, column)) {
      const updatedSelectedCells = [...selectedCells, { row, column }]
      setSelectedCells(updatedSelectedCells)
      
      const updatedWord = updatedSelectedCells.map((cell) => gameGrid[cell.row][cell.column]).join("")
      setWord(updatedWord)
    }
  }

  // Mouse drag handlers
  const handleMouseDown = (row: number, column: number) => {
    if (!isMyTurn) return
    setIsDragging(true)
    setSelectedCells([])
    setWord("")
    addCellToSelection(row, column)
  }

  const handleCellEnter = (row: number, column: number) => {
    if (isDragging) {
      addCellToSelection(row, column)
    }
  }

  const handleMouseUp = () => {
    setIsDragging(false)
  }

  // Touch handlers for mobile
  const handleTouchStart = (row: number, column: number) => {
    if (!isMyTurn) return
    setIsDragging(true)
    setSelectedCells([])
    setWord("")
    addCellToSelection(row, column)
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging) return
    
    e.preventDefault()
    const touch = e.touches[0]
    const element = document.elementFromPoint(touch.clientX, touch.clientY)
    
    if (element) {
      const cellKey = element.getAttribute('data-cell')
      if (cellKey) {
        const [row, column] = cellKey.split('-').map(Number)
        addCellToSelection(row, column)
      }
    }
  }

  const handleTouchEnd = () => {
    setIsDragging(false)
  }

  const handleInputChange = (row: number, column: number, value: string) => {
    // Check if populatedCell is null before updating the game grid
    if (populatedCell === null) {
      const updatedGridArray = [...gameGrid]
      updatedGridArray[row][column] = value.toUpperCase()
      setGameGrid(updatedGridArray)
      setPopulatedCell({ row, column }) // Set the populated cell
    }
  }

  const handleResetSelection = () => {
    if (populatedCell) {
      const updatedGameGrid = [...gameGrid]
      updatedGameGrid[populatedCell.row][populatedCell.column] = "" // Clear the cell
      setGameGrid(updatedGameGrid) // Update the game grid state
    }
    setSelectedCells([])
    setPopulatedCell(null)
    setWord("")
  }

  const validateWord = (selectedCells: { row: number; column: number }[]): { isValid: boolean; error?: string } => {
    // Check if the word is 2 letters or longer
    if (selectedCells.length < 2) {
      return { isValid: false, error: "Word must be at least 2 letters long" }
    }

    // A new letter MUST be placed each turn
    if (!populatedCell) {
      return { isValid: false, error: "You must place a new letter" }
    }

    // The new letter MUST be included in the selected word
    const newLetterIncluded = selectedCells.some(
      (cell) => cell.row === populatedCell.row && cell.column === populatedCell.column
    )
    if (!newLetterIncluded) {
      return { isValid: false, error: "Must use the new letter you added" }
    }

    // Check if each cell is used only once
    const visitedCells = new Set()
    for (const cell of selectedCells) {
      const cellKey = `${cell.row}-${cell.column}`
      if (visitedCells.has(cellKey)) {
        return { isValid: false, error: "Cannot use the same letter twice" }
      }
      visitedCells.add(cellKey)
    }

    // Check if the word forms a continuous path
    const startCell = selectedCells[0]
    const endCell = selectedCells[selectedCells.length - 1]
    let currentCell = startCell

    for (let i = 1; i < selectedCells.length; i++) {
      const nextCell = selectedCells[i]

      // Check if the next cell is a valid neighbor of the current cell
      const isNeighbor =
        Math.abs(nextCell.row - currentCell.row) <= 1 && Math.abs(nextCell.column - currentCell.column) <= 1

      if (!isNeighbor) {
        return { isValid: false, error: "Letters must be connected" }
      }

      currentCell = nextCell
    }

    // Check if the last cell is the ending cell
    if (currentCell.row !== endCell.row || currentCell.column !== endCell.column) {
      return { isValid: false, error: "Invalid path" }
    }

    // Check if the selected cells form a valid word by comparing the word with the game grid
    const selectedWord = selectedCells.map((cell) => gameGrid[cell.row][cell.column]).join("")
    if (selectedWord !== word) {
      return { isValid: false, error: "Word doesn't match selection" }
    }

    return { isValid: true }
  }

  const handleLogout = () => {
    // Emit logout event before disconnecting
    if (socket) {
      socket.emit("user-logout")
      socket.disconnect()
    }

    apiLogout()
      .then(() => {
        window.location.href = "/login" // Redirect to the login page
      })
      .catch((error) => {
        console.error("Error during logout:", error)
        // Redirect anyway in case of error
        window.location.href = "/login"
      })
  }

  console.log("isAuthenticated:", isAuthenticated)
  console.log("gamePhase:", gamePhase)

  const formatTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60)
    const remainingSeconds = seconds % 60
    const formattedTime = `${minutes}:${remainingSeconds < 10 ? "0" : ""}${remainingSeconds}`
    return formattedTime
  }

  return (
    <div>
      {isAuthenticated ? (
        <>
          {isGuest && gamePhase === "lobby" && (
            <div className="fixed top-0 left-0 right-0 bg-yellow-500 text-black py-2 px-4 text-center z-50 font-semibold">
              <span>You&apos;re playing as a guest. </span>
              <Link href="/register" className="underline font-bold hover:text-gray-800">
                Sign up to save your progress
              </Link>
            </div>
          )}
          {gamePhase === "lobby" && (
            <div>
              <button onClick={handleLogout} className="absolute top-4 left-4 bg-transparent border-none p-0 text-white cursor-pointer hover:opacity-70">
                Logout
              </button>
              <Lobby
                onlineUsers={onlineUsers}
                onInvite={handleInvite}
                onCancelInvite={handleCancelInvite}
                waitingForResponse={waitingForResponse}
                receivedInvites={receivedInvites}
                onAcceptInvite={handleAcceptInvite}
                currentUserId={currentUserId}
                currentUserEmail={currentUserEmail}
                currentUserStats={currentUserStats}
                currentUserCountry={currentUserCountry}
                isSearching={isSearching}
                onFindMatch={handleFindMatch}
                onCancelFindMatch={handleCancelFindMatch}
                isGuest={isGuest}
              />
            </div>
          )}
          {gamePhase === "preGame" && (
            <PreGame
              onReady={handleReady}
              onBackToLobby={handleBackToLobby}
              opponentReady={opponentReady}
              player1Id={player1Id}
              player2Id={player2Id}
              player1Email={player1Email}
              player2Email={player2Email}
              player1Rating={player1Rating}
              player2Rating={player2Rating}
              player1Country={player1Country}
              player2Country={player2Country}
              ratingChanges={ratingChanges}
              currentUserId={currentUserId}
            />
          )}
          {gamePhase === "inGame" && (
            <div className="flex flex-col items-center justify-center min-h-screen bg-black">
              <div className={`absolute top-4 left-4 flex gap-2 ${gameResult ? "invisible" : ""}`}>
                <button onClick={handleQuitGame} className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded">
                  Quit Game
                </button>
                <button onClick={handleDebugFillGrid} className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded">
                  [DEBUG] Fill Grid
                </button>
              </div>
              <div className={`timer-display text-white ${gameResult ? "invisible" : ""}`}>{formatTime(remainingTime)}</div>
              <GameGrid
                gridArray={gameGrid}
                selectedCells={selectedCells}
                handleCellClick={handleCellClick}
                handleInputChange={handleInputChange}
                populatedCell={populatedCell}
                isMyTurn={isMyTurn}
                handleCellEnter={handleCellEnter}
                handleMouseDown={handleMouseDown}
                handleMouseUp={handleMouseUp}
                handleTouchStart={handleTouchStart}
                handleTouchMove={handleTouchMove}
                handleTouchEnd={handleTouchEnd}
                isDragging={isDragging}
                lastNewLetterCell={lastNewLetterCell}
                highlightWordCells={highlightWordCells}
              />
              {
                <ButtonContainer
                  handleSubmit={handleSubmit}
                  handleResetSelection={handleResetSelection}
                  currentWord={word}
                  lastSubmittedWord={lastSubmittedWord}
                  isMyTurn={isMyTurn}
                />
              }
              <SubmittedWords
                player1Words={player1Words}
                player2Words={player2Words}
                player1Score={player1Score}
                player2Score={player2Score}
                player1Email={player1Email}
                player2Email={player2Email}
                player1Id={player1Id}
                player2Id={player2Id}
                player1Country={player1Country}
                player2Country={player2Country}
                currentTurnPlayerId={turnPlayerId}
                wordDefinitions={wordDefinitions}
              />
              {/* Game End Modal - shows on top of game screen */}
              {gameResult && (
                <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50">
                  <div className="bg-gray-800 rounded-lg shadow-2xl px-6 py-3 text-white border border-gray-600 flex items-center gap-4">
                    <div className="text-center">
                      <span className={`text-xl font-bold ${gameResult === "win" ? "text-green-400" : gameResult === "lose" ? "text-red-400" : "text-gray-300"}`}>
                        {gameResult === "win" ? "You Win!" : gameResult === "lose" ? "You Lose!" : "Draw!"}
                      </span>
                      {gameEndReason && (
                        <p className="text-xs text-gray-400">{gameEndReason}</p>
                      )}
                    </div>
                    <div className="text-center">
                      <span data-testid="rating-change" className={`text-lg font-bold ${ratingChange > 0 ? "text-green-400" : ratingChange < 0 ? "text-red-400" : "text-gray-400"}`}>
                        {ratingChange > 0 ? "+" : ""}{ratingChange}
                      </span>
                    </div>
                    <button
                      onClick={handleReturnToLobby}
                      className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded transition-colors"
                    >
                      Lobby
                    </button>
                  </div>
                </div>
              )}
              {/* Chat toggle button with unread counter */}
              <button
                onClick={toggleChat}
                className={`fixed top-4 right-4 bg-blue-600 hover:bg-blue-700 text-white p-3 rounded-full shadow-lg z-40 ${gameResult ? "invisible" : ""}`}
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-red-600 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
            </div>
          )}
        </>
      ) : null}
      {showQuitConfirmation && (
        <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-50">
          <div className="bg-gray-800 p-8 rounded-lg text-center max-w-md">
            <h2 className="text-2xl font-bold text-white mb-6">Are you sure you want to quit?</h2>
            <div className="flex gap-4 justify-center">
              <button
                onClick={cancelQuit}
                className="px-8 py-3 bg-green-600 hover:bg-green-700 text-white text-lg font-semibold rounded-lg transition-colors"
              >
                Play
              </button>
              <button
                onClick={confirmQuit}
                className="px-8 py-3 bg-red-600 hover:bg-red-700 text-white text-lg font-semibold rounded-lg transition-colors"
              >
                Quit
              </button>
            </div>
          </div>
        </div>
      )}
      {wordError && (
        <div className="fixed top-1/4 left-1/2 transform -translate-x-1/2 bg-red-600 text-white px-4 py-2 rounded-lg shadow-lg z-50">
          {wordError}
        </div>
      )}
      {chatOpen && gamePhase === "inGame" && (
        <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-50">
          <div className="bg-gray-800 rounded-lg w-full max-w-2xl h-3/4 flex flex-col">
            {/* Header */}
            <div className="flex justify-between items-center p-4 border-b border-gray-700">
              <h2 className="text-xl font-bold text-white">Chat</h2>
              <button onClick={toggleChat} className="text-gray-400 hover:text-white">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Messages area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {chatMessages.map((msg, index) => {
                const isCurrentUser = msg.senderId === currentUserId
                return (
                  <div key={index} className={`flex ${isCurrentUser ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-xs px-4 py-2 rounded-lg ${
                        isCurrentUser ? "bg-blue-600 text-white" : "bg-gray-700 text-white"
                      }`}
                    >
                      <div className="text-xs opacity-75 mb-1">{msg.senderEmail}</div>
                      <div>{msg.message}</div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Input area */}
            <div className="p-4 border-t border-gray-700">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  onKeyPress={(e) => e.key === "Enter" && sendChatMessage()}
                  placeholder="Type a message..."
                  className="flex-1 bg-gray-700 text-white px-4 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button onClick={sendChatMessage} className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg">
                  Send
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default HomePage
