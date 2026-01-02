import React, { FunctionComponent, ChangeEvent } from "react"

interface GameGridProps {
  gridArray: string[][]
  populatedCell: { row: number; column: number } | null
  selectedCells: { row: number; column: number }[]
  handleCellClick: (row: number, column: number) => void
  handleInputChange: (row: number, column: number, value: string) => void
  isMyTurn: boolean
  handleCellEnter: (row: number, column: number) => void
  handleMouseDown: (row: number, column: number) => void
  handleMouseUp: () => void
  handleTouchStart: (row: number, column: number) => void
  handleTouchMove: (e: React.TouchEvent) => void
  handleTouchEnd: () => void
  isDragging: boolean
}

const GameGrid: FunctionComponent<GameGridProps> = ({
  gridArray,
  selectedCells,
  handleCellClick,
  handleInputChange,
  populatedCell,
  isMyTurn,
  handleCellEnter,
  handleMouseDown,
  handleMouseUp,
  handleTouchStart,
  handleTouchMove,
  handleTouchEnd,
  isDragging
}) => {
  return (
    <div 
      id="game-grid" 
      className="w-80 h-80 grid grid-cols-5 grid-rows-5 gap-0 select-none"
      onMouseUp={handleMouseUp}
      onTouchEnd={handleTouchEnd}
      style={{ userSelect: 'none', touchAction: 'none' }}
    >
      {gridArray.map((row, i) =>
        row.map((cell, j) => {
          const isSelected = selectedCells.some((selectedCell) => selectedCell.row === i && selectedCell.column === j)
          const isInputDisabled = !isMyTurn || populatedCell !== null // Disable input if it's not the player's turn or a cell is already populated
          const cursorClass = isDragging ? "cursor-grabbing" : "cursor-pointer"

          if (cell === "" && populatedCell === null) {
            return (
              <input
                key={`${i}-${j}`}
                disabled={isInputDisabled}
                className={`border border-white flex items-center justify-center bg-gray-300 text-black text-center font-bold text-lg select-none ${cursorClass} hover:bg-gray-400 transition-colors duration-150`}
                onClick={() => handleCellClick(i, j)}
                onChange={(e: ChangeEvent<HTMLInputElement>) => handleInputChange(i, j, e.target.value.toUpperCase())}
                maxLength={1}
                onMouseDown={() => handleMouseDown(i, j)}
                onMouseEnter={() => handleCellEnter(i, j)}
                onMouseUp={handleMouseUp}
                onTouchStart={() => handleTouchStart(i, j)}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                data-cell={`${i}-${j}`}
                style={{ userSelect: 'none', touchAction: 'none' }}
              />
            )
          }

          return (
            <div
              key={`${i}-${j}`}
              className={`border border-white flex items-center justify-center font-bold text-lg select-none ${cursorClass} transition-colors duration-150 ${
                isSelected ? "bg-blue-500 text-white shadow-lg transform scale-105" : "bg-gray-700 text-white hover:bg-gray-600"
              }`}
              onClick={() => handleCellClick(i, j)}
              onMouseDown={() => handleMouseDown(i, j)}
              onMouseEnter={() => handleCellEnter(i, j)}
              onMouseUp={handleMouseUp}
              onTouchStart={() => handleTouchStart(i, j)}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              data-cell={`${i}-${j}`}
              style={{ userSelect: 'none', touchAction: 'none' }}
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
