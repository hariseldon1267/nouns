// components/ScoreBoard.tsx

import React, { FunctionComponent } from "react"

interface ScoreBoardProps {
  player1Score: number
  player2Score: number
  player1Email: string
  player2Email: string
}

const ScoreBoard: FunctionComponent<ScoreBoardProps> = ({ player1Score, player2Score, player1Email, player2Email }) => {
  return (
    <div id="score-board" className="flex space-x-4 mb-4">
      <div id="player1-score" className="border-2 border-white p-2 text-white">
        {player1Email} Score: {player1Score}
      </div>
      <div id="player2-score" className="border-2 border-white p-2 text-white">
        {player2Email} Score: {player2Score}
      </div>
    </div>
  )
}

export default ScoreBoard
