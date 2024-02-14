// components/ScoreBoard.tsx

import React, { FunctionComponent } from 'react';

interface ScoreBoardProps {
  player1Score: number;
  player2Score: number;
}

const ScoreBoard: FunctionComponent<ScoreBoardProps> = ({ player1Score, player2Score }) => {
  return (
    <div id="score-board" className="flex space-x-4 mb-4">
      <div id="player1-score" className="border-2 border-white p-2 text-white">
        Player 1 Score: {player1Score}
      </div>
      <div id="player2-score" className="border-2 border-white p-2 text-white">
        Player 2 Score: {player2Score}
      </div>
    </div>
  );
};

export default ScoreBoard;
