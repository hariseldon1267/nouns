// components/SubmittedWords.tsx

import React, { FunctionComponent } from "react"

interface SubmittedWordsProps {
  player1Words: string[]
  player2Words: string[]
  player1Email: string
  player2Email: string
  player1Score: number
  player2Score: number
}

const SubmittedWords: FunctionComponent<SubmittedWordsProps> = ({
  player1Words,
  player2Words,
  player1Email,
  player2Email,
  player1Score,
  player2Score
}) => {
  return (
    <div className="flex justify-between items-start w-3/4 mx-auto">
      {" "}
      {/* Adjusted width of the container */}
      <div className="w-1/2 px-4">
        {" "}
        {/* Added padding to increase space */}
        <h3 className="text-center">
          {player1Email} {player1Score}
        </h3>
        <ul>
          {player1Words.map((word, index) => (
            <li key={index}>{word}</li>
          ))}
        </ul>
      </div>
      <div className="w-1/2 px-4">
        {" "}
        {/* Added padding to increase space */}
        <h3 className="text-center">
          {player2Email} {player2Score}
        </h3>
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
