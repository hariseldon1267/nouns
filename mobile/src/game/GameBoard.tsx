import { useCallback, useRef, type ComponentRef } from "react"
import { useLatest } from "@/hooks/use-latest"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { GestureDetector, usePanGesture } from "react-native-gesture-handler"
import { scheduleOnRN } from "react-native-worklets"

import { toBoardLetter } from "@/game/alphabet"
import type { Cell } from "@/game/game-context"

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
  // Board edge length in px (the 5×5 grid fills it). Callers derive it from the
  // window size so the board grows on wide screens.
  size: number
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
  onPlaceLetter,
  size
}: GameBoardProps) {
  const cellSize = Math.floor(size / 5)
  const fontSize = Math.round(cellSize * 0.32)
  const cellDims = { width: cellSize, height: cellSize }
  const isSelected = (r: number, c: number) => selectedCells.some((cell) => cell.row === r && cell.column === c)
  const isHighlighted = (r: number, c: number) => highlightCells.some((cell) => cell.row === r && cell.column === c)
  const isNewLetter = (r: number, c: number) => lastNewLetterCell?.row === r && lastNewLetterCell?.column === c
  const isPlacedLetter = (r: number, c: number) => newLetterCell?.row === r && newLetterCell?.column === c

  // Drag-select. Pan only activates after a small movement, so a plain tap still
  // falls through to the per-cell Pressable (tap-select) and to empty-cell
  // TextInputs (letter entry); a drag builds the path cell-by-cell. The handler is
  // read through a ref so the gesture object stays stable across renders.
  const onDragCellRef = useLatest(onDragCell)
  const dispatchDrag = useCallback((r: number, c: number) => onDragCellRef.current(r, c), [onDragCellRef])

  // Empty-cell inputs by cell index, to wipe a character the board refuses (a
  // Cyrillic letter, a digit). The input is controlled (value ""), but on native
  // a rejected keystroke changes no state, so nothing re-renders to remove it.
  const inputs = useRef(new Map<number, ComponentRef<typeof TextInput>>())

  const pan = usePanGesture({
    onUpdate: (e) => {
      "worklet"
      const column = Math.floor(e.x / cellSize)
      const row = Math.floor(e.y / cellSize)
      if (row < 0 || row > 4 || column < 0 || column > 4) return
      scheduleOnRN(dispatchDrag, row, column)
    }
  })

  return (
    <GestureDetector gesture={pan}>
      <View style={[styles.board, { width: cellSize * 5 }]} testID="game-grid">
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
                    accessibilityLabel={`Empty cell, row ${r + 1}, column ${c + 1}`}
                    style={[styles.cell, cellDims, styles.inputCell, { fontSize }]}
                    maxLength={1}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    editable={editable}
                    value=""
                    ref={(input) => {
                      if (input) inputs.current.set(r * 5 + c, input)
                      else inputs.current.delete(r * 5 + c)
                    }}
                    onChangeText={(text) => {
                      // Always passed on: a refused character gets a hint from onPlaceLetter.
                      if (!toBoardLetter(text)) inputs.current.get(r * 5 + c)?.clear()
                      onPlaceLetter(r, c, text)
                    }}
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
                    cellDims,
                    styles.filledCell,
                    highlight && styles.highlightCell,
                    selected && styles.selectedCell
                  ]}
                  role="button"
                  aria-pressed={selected}
                  onPress={() => (empty ? undefined : onSelectCell(r, c))}
                  disabled={empty}
                >
                  <Text style={[styles.cellText, { fontSize }, (isNewLetter(r, c) || placed) && styles.newLetterText]}>{value}</Text>
                </Pressable>
              )
            })}
          </View>
        ))}
      </View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  board: { alignSelf: "center" },
  row: { flexDirection: "row" },
  cell: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center"
  },
  inputCell: { backgroundColor: "#d1d5db", color: "#000", fontWeight: "700", textAlign: "center" },
  filledCell: { backgroundColor: "#374151" },
  highlightCell: { backgroundColor: "#16a34a" },
  selectedCell: { backgroundColor: "#3b82f6" },
  cellText: { color: "#fff", fontWeight: "700" },
  newLetterText: { color: "#fde047" }
})
