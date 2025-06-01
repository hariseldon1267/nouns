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
    <div className="flex justify-between items-start w-3/4 mx-auto">
      <div className="w-1/2 px-4">
        <div className={`text-center ${getTextColor(player1Id)} flex justify-between`}>
          <span>{player1Email}</span>
          <span>{player1Score}</span>
        </div>
        <ul>
          {player1Words.map((word, index) => (
            <li key={index} className="flex justify-between">
              <span>{word}</span>
              <span>{word.length}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="w-1/2 px-4">
        <div className={`text-center ${getTextColor(player2Id)} flex justify-between`}>
          <span>{player2Email}</span>
          <span>{player2Score}</span>
        </div>
        <ul>
          {player2Words.map((word, index) => (
            <li key={index} className="flex justify-between">
              <span>{word}</span>
              <span>{word.length}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export default SubmittedWords
