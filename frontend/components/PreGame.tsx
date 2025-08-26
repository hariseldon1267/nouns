import React from "react"

type PreGameProps = {
  onReady: () => void
  onBackToLobby: () => void
  opponentReady: boolean
}

const PreGame: React.FC<PreGameProps> = ({ onReady, onBackToLobby, opponentReady }) => {
  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-black text-white">
      <div className="text-center">
        <h2 className="text-3xl font-bold mb-8">Pre-Game Screen</h2>
        
        <div className="mb-6 flex gap-4">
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
