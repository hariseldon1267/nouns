// components/SubmittedWords.tsx

import React, { FunctionComponent } from "react"

interface SubmittedWordsProps {
  player1Words: string[]
  player2Words: string[]
  player1Email: string
  player2Email: string
}

const SubmittedWords: FunctionComponent<SubmittedWordsProps> = ({
  player1Words,
  player2Words,
  player1Email,
  player2Email
}) => {
  return (
    <div className="flex justify-between items-start">
      <div className="w-1/2">
        <h3 className="text-center">{player1Email}</h3>
        <ul>
          {player1Words.map((word, index) => (
            <li key={index}>{word}</li>
          ))}
        </ul>
      </div>
      <div className="w-1/2">
        <h3 className="text-center">{player2Email}</h3>
        <ul>
          {player2Words.map((word, index) => (
            <li key={index}>{word}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export default SubmittedWords
