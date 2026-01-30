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
  lastNewLetterCell: { row: number; column: number } | null
  highlightWordCells: { row: number; column: number }[]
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
  isDragging,
  lastNewLetterCell,
  highlightWordCells
}) => {
  const isLastNewLetter = (row: number, col: number) => {
    return lastNewLetterCell?.row === row && lastNewLetterCell?.column === col
  }

  const isHighlightedWord = (row: number, col: number) => {
    return highlightWordCells.some(cell => cell.row === row && cell.column === col)
  }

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
          const isInputDisabled = !isMyTurn || populatedCell !== null
          const cursorClass = isDragging ? "cursor-grabbing" : "cursor-pointer"
          const isNewLetter = isLastNewLetter(i, j)
          const isWordHighlight = isHighlightedWord(i, j)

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

          // Determine background color
          let bgClass = "bg-gray-700 hover:bg-gray-600"
          if (isSelected) {
            bgClass = "bg-blue-500 shadow-lg transform scale-105"
          } else if (isWordHighlight) {
            bgClass = "bg-green-600"
          }

          // Determine text color
          let textClass = "text-white"
          if (isNewLetter) {
            textClass = "text-yellow-300"
          }

          return (
            <div
              key={`${i}-${j}`}
              className={`border border-white flex items-center justify-center font-bold text-lg select-none ${cursorClass} transition-colors duration-300 ${bgClass} ${textClass}`}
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
