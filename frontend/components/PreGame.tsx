import React from "react"
import { countryCodeToFlag } from "../utils/countryUtils"

type PreGameProps = {
  onReady: () => void
  onBackToLobby: () => void
  opponentReady: boolean
  player1Id: string | null
  player2Id: string | null
  player1Email: string
  player2Email: string
  player1Rating: number
  player2Rating: number
  player1Country: string | null
  player2Country: string | null
  ratingChanges: {
    player1: { win: number; draw: number; loss: number }
    player2: { win: number; draw: number; loss: number }
  } | null
  currentUserId: string | null
}

const PreGame: React.FC<PreGameProps> = ({
  onReady,
  onBackToLobby,
  opponentReady,
  player1Id,
  player2Id,
  player1Email,
  player2Email,
  player1Rating,
  player2Rating,
  player1Country,
  player2Country,
  ratingChanges,
  currentUserId
}) => {
  // Determine which player is current user
  const isPlayer1 = currentUserId === player1Id
  const myChanges = isPlayer1 ? ratingChanges?.player1 : ratingChanges?.player2
  const myRating = isPlayer1 ? player1Rating : player2Rating
  const opponentRating = isPlayer1 ? player2Rating : player1Rating
  const myEmail = isPlayer1 ? player1Email : player2Email
  const opponentEmail = isPlayer1 ? player2Email : player1Email
  const myCountry = isPlayer1 ? player1Country : player2Country
  const opponentCountry = isPlayer1 ? player2Country : player1Country

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-black text-white">
      <div className="text-center max-w-2xl">
        <h2 className="text-3xl font-bold mb-8">Pre-Game Screen</h2>

        {/* Players Info */}
        <div className="mb-8 flex justify-center gap-8">
          <div className="text-center">
            <p className="text-sm text-gray-400">You</p>
            {myCountry && <p className="text-3xl">{countryCodeToFlag(myCountry)}</p>}
            <p className="text-lg font-semibold">{myEmail}</p>
            <p className="text-yellow-400">Rating: {myRating}</p>
          </div>
          <div className="text-4xl text-gray-600">VS</div>
          <div className="text-center">
            <p className="text-sm text-gray-400">Opponent</p>
            {opponentCountry && <p className="text-3xl">{countryCodeToFlag(opponentCountry)}</p>}
            <p className="text-lg font-semibold">{opponentEmail}</p>
            <p className="text-yellow-400">Rating: {opponentRating}</p>
          </div>
        </div>

        {/* Rating Changes Preview */}
        {myChanges && (
          <div className="mb-8 p-6 bg-gray-800 rounded-lg">
            <h3 className="text-xl font-bold mb-4">Potential Rating Changes</h3>
            <div className="flex justify-center gap-6">
              <div className="text-center">
                <p className="text-sm text-gray-400 mb-1">If you win</p>
                <p className={`text-2xl font-bold ${myChanges.win > 0 ? "text-green-400" : "text-red-400"}`}>
                  {myChanges.win > 0 ? "+" : ""}{myChanges.win}
                </p>
              </div>
              <div className="text-center">
                <p className="text-sm text-gray-400 mb-1">If draw</p>
                <p className={`text-2xl font-bold ${myChanges.draw > 0 ? "text-green-400" : myChanges.draw < 0 ? "text-red-400" : "text-gray-400"}`}>
                  {myChanges.draw > 0 ? "+" : ""}{myChanges.draw}
                </p>
              </div>
              <div className="text-center">
                <p className="text-sm text-gray-400 mb-1">If you lose</p>
                <p className={`text-2xl font-bold ${myChanges.loss > 0 ? "text-green-400" : "text-red-400"}`}>
                  {myChanges.loss > 0 ? "+" : ""}{myChanges.loss}
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="mb-6 flex gap-4 justify-center">
          <button
            onClick={onBackToLobby}
            className="px-6 py-3 bg-gray-600 hover:bg-gray-700 text-white text-lg font-semibold rounded-lg transition-colors"
          >
            Back to Lobby
          </button>
          <button
            onClick={onReady}
            className="px-8 py-3 bg-blue-600 hover:bg-blue-700 text-white text-lg font-semibold rounded-lg transition-colors"
          >
            Ready
          </button>
        </div>

        <div className="text-lg">
          {opponentReady ? (
            <p className="text-green-400 font-semibold">Opponent is ready!</p>
          ) : (
            <p className="text-yellow-400">Waiting for opponent...</p>
          )}
        </div>
      </div>
    </div>
  )
}

export default PreGame
