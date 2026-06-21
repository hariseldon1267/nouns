import { useCallback, useMemo, useRef } from "react"
import { Dimensions, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { Gesture, GestureDetector } from "react-native-gesture-handler"
import { scheduleOnRN } from "react-native-worklets"

import { Cell } from "@/game/game-context"

interface GameBoardProps {
  grid: string[][]
  selectedCells: Cell[]
  newLetterCell: Cell | null
  lastNewLetterCell: Cell | null
  highlightCells: Cell[]
  isMyTurn: boolean
  onSelectCell: (row: number, column: number) => void
  onDragCell: (row: number, column: number) => void
  onPlaceLetter: (row: number, column: number, letter: string) => void
}

// 5×5 board. Empty cells are TextInputs for placing the single new letter each
// turn; filled cells build the word path — by tapping (per-cell) or by dragging
// across them (the pan gesture below). Ported from frontend/components/GameGrid.tsx,
// which supports both tap and touch-drag.
export default function GameBoard({
  grid,
  selectedCells,
  newLetterCell,
  lastNewLetterCell,
  highlightCells,
  isMyTurn,
  onSelectCell,
  onDragCell,
  onPlaceLetter
}: GameBoardProps) {
  const isSelected = (r: number, c: number) => selectedCells.some((cell) => cell.row === r && cell.column === c)
  const isHighlighted = (r: number, c: number) => highlightCells.some((cell) => cell.row === r && cell.column === c)
  const isNewLetter = (r: number, c: number) => lastNewLetterCell?.row === r && lastNewLetterCell?.column === c
  const isPlacedLetter = (r: number, c: number) => newLetterCell?.row === r && newLetterCell?.column === c

  // Drag-select. Pan only activates after a small movement, so a plain tap still
  // falls through to the per-cell Pressable (tap-select) and to empty-cell
  // TextInputs (letter entry); a drag builds the path cell-by-cell. The handler is
  // read through a ref so the gesture object stays stable across renders.
  const onDragCellRef = useRef(onDragCell)
  onDragCellRef.current = onDragCell
  const dispatchDrag = useCallback((r: number, c: number) => onDragCellRef.current(r, c), [])

  const pan = useMemo(
    () =>
      Gesture.Pan().onUpdate((e) => {
        "worklet"
        const column = Math.floor(e.x / cellSize)
        const row = Math.floor(e.y / cellSize)
        if (row < 0 || row > 4 || column < 0 || column > 4) return
        scheduleOnRN(dispatchDrag, row, column)
      }),
    [dispatchDrag]
  )

  return (
    <GestureDetector gesture={pan}>
      <View style={styles.board} testID="game-grid">
        {grid.map((row, r) => (
          <View key={r} style={styles.row}>
            {row.map((value, c) => {
              const empty = value === ""
              // Empty cells always render as the light input cell (so the board
              // looks identical for both players); they only accept a typed letter
              // while it's the player's turn and no new letter has been placed yet.
              if (empty) {
                const editable = isMyTurn && !newLetterCell
                return (
                  <TextInput
                    key={c}
                    testID={`cell-${r}-${c}`}
                    style={[styles.cell, styles.inputCell]}
                    maxLength={1}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    editable={editable}
                    value=""
                    onChangeText={(text) => onPlaceLetter(r, c, text)}
                  />
                )
              }

              const selected = isSelected(r, c)
              const highlight = !selected && isHighlighted(r, c)
              const placed = isPlacedLetter(r, c)
              return (
                <Pressable
                  key={c}
                  testID={`cell-${r}-${c}`}
                  style={[
                    styles.cell,
                    styles.filledCell,
                    highlight && styles.highlightCell,
                    selected && styles.selectedCell,
                    placed && styles.placedCell
                  ]}
                  onPress={() => (empty ? undefined : onSelectCell(r, c))}
                  disabled={empty}
                >
                  <Text style={[styles.cellText, (isNewLetter(r, c) || placed) && styles.newLetterText]}>{value}</Text>
                </Pressable>
              )
            })}
          </View>
        ))}
      </View>
    </GestureDetector>
  )
}

const screenWidth = Dimensions.get("window").width
const boardSize = Math.min(screenWidth - 32, 360)
const cellSize = Math.floor(boardSize / 5)

const styles = StyleSheet.create({
  board: { width: cellSize * 5, alignSelf: "center" },
  row: { flexDirection: "row" },
  cell: {
    width: cellSize,
    height: cellSize,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center"
  },
  inputCell: { backgroundColor: "#d1d5db", color: "#000", fontWeight: "700", fontSize: 20, textAlign: "center" },
  filledCell: { backgroundColor: "#374151" },
  highlightCell: { backgroundColor: "#16a34a" },
  selectedCell: { backgroundColor: "#3b82f6" },
  placedCell: { backgroundColor: "#1d4ed8" },
  cellText: { color: "#fff", fontWeight: "700", fontSize: 20 },
  newLetterText: { color: "#fde047" }
})
