import React, { FunctionComponent } from "react"

interface SubmittedWordsProps {
  player1Words: string[]
  player2Words: string[]
  player1Email: string
  player2Email: string
  player1Score: number
  player2Score: number
  currentTurnPlayerId: string | null
  player1Id: string | null
  player2Id: string | null
}

const SubmittedWords: FunctionComponent<SubmittedWordsProps> = ({
  player1Words,
  player2Words,
  player1Email,
  player2Email,
  player1Score,
  player2Score,
  currentTurnPlayerId,
  player1Id,
  player2Id
}) => {
  console.log("SubmittedWords:", { player1Id, player2Id, currentTurnPlayerId })
  const getTextColor = (playerId: string | null) => {
    return playerId === currentTurnPlayerId ? "bg-green-500 text-black" : "bg-transparent text-white"
  }

  return (
    <div className="flex justify-between items-start w-3/4 mx-auto mt-4 gap-4">
      <div className="flex-1">
        <div className={`px-3 py-2 rounded-t-lg border-2 border-white ${getTextColor(player1Id)} flex justify-between font-bold`}>
          <span className="text-sm truncate pr-2">{player1Email}</span>
          <span>{player1Score}</span>
        </div>
        <div className="border-2 border-t-0 border-white rounded-b-lg bg-gray-800 max-h-32 overflow-y-auto">
          {player1Words.length > 0 ? (
            <ul className="text-white text-xs">
              {player1Words.map((word, index) => (
                <li key={index} className="flex justify-between px-3 py-1 hover:bg-gray-700 border-b border-gray-600 last:border-b-0">
                  <span className="font-medium uppercase">{word}</span>
                  <span className="text-gray-300">{word.length}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-3 py-2 text-gray-400 text-xs text-center">No words yet</div>
          )}
        </div>
      </div>
      
      <div className="flex-1">
        <div className={`px-3 py-2 rounded-t-lg border-2 border-white ${getTextColor(player2Id)} flex justify-between font-bold`}>
          <span className="text-sm truncate pr-2">{player2Email}</span>
          <span>{player2Score}</span>
        </div>
        <div className="border-2 border-t-0 border-white rounded-b-lg bg-gray-800 max-h-32 overflow-y-auto">
          {player2Words.length > 0 ? (
            <ul className="text-white text-xs">
              {player2Words.map((word, index) => (
                <li key={index} className="flex justify-between px-3 py-1 hover:bg-gray-700 border-b border-gray-600 last:border-b-0">
                  <span className="font-medium uppercase">{word}</span>
                  <span className="text-gray-300">{word.length}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-3 py-2 text-gray-400 text-xs text-center">No words yet</div>
          )}
        </div>
      </div>
    </div>
  )
}

export default SubmittedWords
