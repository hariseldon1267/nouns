import React from "react"

type PreGameProps = {
  onReady: () => void
  opponentReady: boolean
}

const PreGame: React.FC<PreGameProps> = ({ onReady, opponentReady }) => {
  return (
    <div>
      <h2>Pre-Game Screen</h2>
      <button onClick={onReady}>Ready</button>
      {opponentReady ? <p>Opponent is ready!</p> : <p>Waiting for opponent...</p>}
    </div>
  )
}

export default PreGame
