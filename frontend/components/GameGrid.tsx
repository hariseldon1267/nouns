import React, { FunctionComponent, ChangeEvent } from "react"

interface GameGridProps {
  gridArray: string[][]
  populatedCell: { row: number; column: number } | null
  selectedCells: { row: number; column: number }[]
  handleCellClick: (row: number, column: number) => void
  handleInputChange: (row: number, column: number, value: string) => void
  isMyTurn: boolean
}

const GameGrid: FunctionComponent<GameGridProps> = ({
  gridArray,
  selectedCells,
  handleCellClick,
  handleInputChange,
  populatedCell,
  isMyTurn
}) => {
  return (
    <div id="game-grid" className="w-80 h-80 grid grid-cols-5 grid-rows-5 gap-0">
      {gridArray.map((row, i) =>
        row.map((cell, j) => {
          const isSelected = selectedCells.some((selectedCell) => selectedCell.row === i && selectedCell.column === j)
          const isInputDisabled = !isMyTurn || populatedCell !== null // Disable input if it's not the player's turn or a cell is already populated

          if (cell === "" && populatedCell === null) {
            return (
              <input
                key={`${i}-${j}`}
                disabled={isInputDisabled}
                className={`border border-white flex items-center justify-center bg-gray-300 text-center font-bold text-lg`}
                onClick={() => handleCellClick(i, j)}
                onChange={(e: ChangeEvent<HTMLInputElement>) => handleInputChange(i, j, e.target.value.toUpperCase())}
                maxLength={1}
              />
            )
          }

          return (
            <div
              key={`${i}-${j}`}
              className={`border border-white flex items-center justify-center font-bold text-lg ${
                isSelected ? "bg-gray-300" : "bg-gray-700"
              }`}
              onClick={() => handleCellClick(i, j)}
            >
              {cell}
            </div>
          )
        })
      )}
    </div>
  )
}

export default GameGrid
