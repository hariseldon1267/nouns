import React, { FunctionComponent, useState, useEffect } from "react"
import Lobby from "../components/Lobby"
import PreGame from "../components/PreGame"
import GameGrid from "../components/GameGrid"
import ScoreBoard from "../components/ScoreBoard"
import ButtonContainer from "../components/ButtonContainer"
import { useRouter } from "next/router"
import { User } from "../types/user"
import { io, Socket } from "socket.io-client"

const baseUrl = "http://localhost:4000"

const gridArray = Array.from({ length: 5 }, () => Array(5).fill(""))

const HomePage: FunctionComponent = () => {
  const router = useRouter()

  const [socket, setSocket] = useState<Socket | null>(null)
  const [waitingForResponse, setWaitingForResponse] = useState({})
  const [receivedInvites, setReceivedInvites] = useState({})
  const [opponentReady, setOpponentReady] = useState(false)

  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [gamePhase, setGamePhase] = useState("lobby") // 'lobby', 'preGame', 'inGame'
  const [onlineUsers, setOnlineUsers] = useState<User[]>([])
  const [gameId, setGameId] = useState("")
  const [selectedCells, setSelectedCells] = useState<{ row: number; column: number }[]>([])
  const [word, setWord] = useState("")
  const [gameGrid, setGameGrid] = useState(gridArray)
  const [player1Score, setPlayer1Score] = useState(0)
  const [player2Score, setPlayer2Score] = useState(0)
  const [populatedCell, setPopulatedCell] = useState<{ row: number; column: number } | null>(null)

  useEffect(() => {
    // Fetch the user's ID from the API
    fetch(`${baseUrl}/api/getCurrentUserId`, {
      method: "GET",
      credentials: "include"
    })
      .then((res) => res.json())
      .then((data) => {
        setCurrentUserId(data.userId)
      })
      .catch((error) => console.error("Failed to fetch user ID:", error))
  }, [])

  // ============ SOCKET EVENT LISTENERS ============= //
  // useEffect(() => {
  //   const newSocket = io(baseUrl, { autoConnect: true })
  //   setSocket(newSocket)

  //   // Log all events
  //   const logAllEvents = (event: string, data: any) => {
  //     console.log(`Event: ${event}`, data)
  //   }

  //   newSocket.onAny(logAllEvents)

  //   return () => {
  //     newSocket.offAny(logAllEvents)
  //     newSocket.close()
  //   }
  // }, [])
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("debug", "socket.io-client:socket")
    }
  }, [])
  useEffect(() => {
    if (isAuthenticated) {
      const newSocket = io(baseUrl)
      setSocket(newSocket)

      newSocket.on("connect", () => {
        console.log(`Socket connected with ID: ${newSocket.id}`)
        if (currentUserId) {
          newSocket.emit("user-connected", currentUserId)
          console.log(`Emitted 'user-connected' for user ID: ${currentUserId}`)

          // Fetch the current user's email
          fetch(`${baseUrl}/api/currentUser`, {
            method: "GET",
            credentials: "include"
          })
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

      newSocket.on("pre-game", (data) => {
        console.log(`Pre game with ${data.opponentUserName}`)
        setGameId(data.gameId)
        setGamePhase("preGame")
        console.log(data)
        console.log(currentUserId)
      })

      newSocket.on("opponent-ready", () => {
        setOpponentReady(true)
      })

      newSocket.on("game-start", (data) => {
        console.log(`Game starting with ID: ${data.gameId} on socket: ${newSocket.id}`)
        setGamePhase("inGame") // Update the game phase to inGame
        setGameGrid(data.gameData.gameGrid) // Set the initial game grid
      })

      // Clean up the socket connection when the component is unmounted
      return () => {
        newSocket.off("connect")
        newSocket.off("receive-invite")
        newSocket.off("opponent-ready")
        newSocket.off("game-start")
        newSocket.close()
      }
    }
  }, [isAuthenticated, currentUserId])

  // ========== SOCKET EMITTERS ========== //

  const handleInvite = (userId: string) => {
    console.log("Emitting send-invite event with data:", { toUserId: userId, fromUserId: currentUserId })
    setWaitingForResponse((prev) => ({ ...prev, [userId]: true }))
    if (socket && currentUserId) {
      socket.emit("send-invite", {
        toUserId: userId,
        fromUserId: currentUserId
      })
    }
  }

  const handleReceiveInvite = (fromUserId: string) => {
    setReceivedInvites((prev) => ({ ...prev, [fromUserId]: true }))
  }

  const handleAcceptInvite = (userId: string) => {
    if (socket && currentUserId) {
      socket.emit("accept-invite", {
        fromUserId: userId,
        toUserId: currentUserId
      })
    }
    // Reset the states as necessary
    setWaitingForResponse((prev) => ({ ...prev, [userId]: false }))
    setReceivedInvites((prev) => ({ ...prev, [userId]: false }))
  }

  const handleReady = () => {
    if (!gameId || !currentUserId) {
      console.log("gameId is " + gameId + " , currentUserId id " + currentUserId)
      console.error("Game ID or User ID is missing.")
      return
    }
    socket?.emit("player-ready", { gameId, playerId: currentUserId })
  } //sdfsf

  ///////////

  useEffect(() => {
    if (word.length === 0) {
      console.error("Invalid word")
    }
  }, [word])

  useEffect(() => {
    fetch(`${baseUrl}/api/isAuthenticated`, {
      method: "GET",
      credentials: "include"
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.isAuthenticated) {
          setIsAuthenticated(true)
        } else {
          router.push("/login")
        }
      })
      .catch((error) => console.error("Failed to fetch authentication status:", error))
  }, [])

  useEffect(() => {
    fetch(`${baseUrl}/api/getOnlineUsers`, {
      method: "GET",
      credentials: "include"
    })
      .then((res) => res.json())
      .then((data) => {
        setOnlineUsers(data.onlineUsers)
      })
      .catch((error) => console.error("Failed to fetch online users:", error))
  }, [])

  const handleCellClick = (row: number, column: number) => {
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

  const handleInputChange = (row: number, column: number, value: string) => {
    // Check if populatedCell is null before updating the game grid
    if (populatedCell === null) {
      const updatedGridArray = [...gameGrid]
      updatedGridArray[row][column] = value.toUpperCase()
      setGameGrid(updatedGridArray)
      setPopulatedCell({ row, column }) // Set the populated cell
    }
  }

  // const resetGrid = () => {
  //   // Send the gameId along with the reset request to the backend
  //   const payload = {
  //     gameId // Include the gameId in the payload
  //   }
  //   // Send the reset request to the backend
  //   fetch(`${baseUrl}/api/resetGrid`, {
  //     method: "POST",
  //     headers: {
  //       "Content-Type": "application/json"
  //     },
  //     body: JSON.stringify(payload),
  //     credentials: "include"
  //   })
  //     .then((response) => response.json())
  //     .then((data) => {
  //       const gameId = data.game.gameId // Get the gameId from the response
  //       setGameId(gameId) // Store the gameId in the state
  //       console.log(data) // Check the response in the browser console
  //       const initialGridArray = data.game.gameGrid
  //       setGameGrid(initialGridArray)
  //     })
  //     .catch((error) => {
  //       // Handle any errors that occurred during the request
  //     })

  //   setSelectedCells([])
  //   setWord("")
  //   setPlayer1Score(0)
  //   setPlayer2Score(0)
  //   //setCellPopulated(false);
  // }

  const validateWord = (selectedCells: { row: number; column: number }[]) => {
    // Check if the word is 2 letters or longer
    if (selectedCells.length < 2) {
      return false
    }

    // Check if each cell is used only once
    const visitedCells = new Set()
    for (const cell of selectedCells) {
      const cellKey = `${cell.row}-${cell.column}`
      if (visitedCells.has(cellKey)) {
        return false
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
        return false
      }

      currentCell = nextCell
    }

    // Check if the last cell is the ending cell
    if (currentCell.row !== endCell.row || currentCell.column !== endCell.column) {
      return false
    }

    // Check if the selected cells form a valid word by comparing the word with the game grid
    const selectedWord = selectedCells.map((cell) => gameGrid[cell.row][cell.column]).join("")
    return selectedWord === word
  }

  const handleSubmit = () => {
    // Validate the word formed by the selected cells
    const isValidWord = validateWord(selectedCells)

    if (isValidWord) {
      // Generate the updated game grid
      const updatedGameGrid = [...gameGrid] // Start with a copy of the current game grid

      // For each selected cell, replace the corresponding cell in the updated game grid with the corresponding letter from the word
      selectedCells.forEach((selectedCell, i) => {
        updatedGameGrid[selectedCell.row][selectedCell.column] = word[i]
      })

      // Send the selectedCells, word, and gameId to the backend
      const payload = {
        gameId, // Include the gameId in the payload
        selectedCells,
        word,
        gameGrid: updatedGameGrid
      }

      // Remove the last letter from the word before sending the request
      const newWord = word.slice(0, -1)
      setWord(newWord)

      // Send the submit request to the backend
      fetch(`${baseUrl}/api/submitWord`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        credentials: "include"
      })
        .then((response) => {
          if (response.status === 400) {
            // The word was invalid. Remove the last letter from the game grid.
            if (populatedCell) {
              const updatedGameGrid = [...gameGrid]
              updatedGameGrid[populatedCell.row][populatedCell.column] = ""
              setGameGrid(updatedGameGrid)
            }
          } else {
            return response.json()
          }
        })
        .then((data) => {
          // Handle the response from the backend
          // Update the UI or perform any necessary actions

          // Reset the selectedCells and word
          setSelectedCells([])
          setWord("")
          setPopulatedCell(null)
        })
        .catch((error) => {
          // Handle any errors that occurred during the request
          console.error(error)
        })
    } else {
      // Display an error message or handle invalid word
      console.log("Invalid word!")
    }
    // setCellPopulated(false);
  }
  //sdfdfdfddfdf
  const handleLogout = () => {
    fetch(`${baseUrl}/logout`, {
      method: "GET",
      credentials: "include"
    })
      .then((response) => response.json())
      .then((data) => {
        if (data.message === "Logged out") {
          window.location.href = "/auth" // Redirect to the auth page
        }
      })
      .catch((error) => {
        console.error("Error during logout:", error)
      })
  }

  console.log("isAuthenticated:", isAuthenticated)
  console.log("gamePhase:", gamePhase)

  return (
    <div>
      {isAuthenticated ? (
        <>
          {gamePhase === "lobby" && (
            <div>
              <Lobby
                onlineUsers={onlineUsers}
                onInvite={handleInvite}
                waitingForResponse={waitingForResponse}
                receivedInvites={receivedInvites}
                onAcceptInvite={handleAcceptInvite}
              />
            </div>
          )}
          {gamePhase === "preGame" && <PreGame onReady={handleReady} opponentReady={opponentReady} />}
          {gamePhase === "inGame" && (
            <div className="flex flex-col items-center justify-center min-h-screen bg-black">
              <h1 className="text-2xl font-bold mb-4 text-white">My Game</h1>
              <button onClick={handleLogout} className="mb-4 text-white">
                Logout
              </button>
              <GameGrid
                gridArray={gameGrid}
                selectedCells={selectedCells}
                handleCellClick={handleCellClick}
                handleInputChange={handleInputChange}
                populatedCell={populatedCell}
              />
              <ScoreBoard player1Score={player1Score} player2Score={player2Score} />
              {/* <ButtonContainer handleSubmit={handleSubmit} resetGrid={resetGrid} /> */}
            </div>
          )}
        </>
      ) : null}
    </div>
  )
}

export default HomePage
