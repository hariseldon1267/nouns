import React from "react"

interface GameEndModalProps {
  message: string
  onClose: () => void
}

const GameEndModal: React.FC<GameEndModalProps> = ({ message, onClose }) => {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-75">
      <div className="bg-white p-4 rounded-lg shadow-lg">
        <h2 className="text-2xl font-bold mb-4">{message}</h2>
        <button onClick={onClose} className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-700">
          OK
        </button>
      </div>
    </div>
  )
}

export default GameEndModal
