import type { Cell } from "@contracts/payloads"

// The rules for building a word on the board, kept free of React so they can be
// unit-tested (src/game/__tests__/selection.test.ts). GameProvider holds the
// state and calls these. The server checks every move again against its own
// grid (backend/src/moveValidation.ts); these rules give instant feedback and
// keep the board from offering moves the server would refuse.

export interface SelectionState {
  grid: string[][]
  selectedCells: Cell[]
  // This turn's placed letter, or null before it's placed.
  newLetterCell: Cell | null
  isMyTurn: boolean
}

const sameCell = (a: Cell, b: Cell): boolean => a.row === b.row && a.column === b.column

// One step up, down, left or right. Diagonals don't count, as on the server.
export const isOrthogonalStep = (a: Cell, b: Cell): boolean =>
  Math.abs(a.row - b.row) + Math.abs(a.column - b.column) === 1

export const wordOf = (selectedCells: Cell[], grid: string[][]): string =>
  selectedCells.map((c) => grid[c.row][c.column]).join("")

// Whether any tracing is possible: a word must include this turn's new letter,
// so tracing waits until it's placed, and only letters can be traced.
const canTrace = ({ grid, newLetterCell, isMyTurn }: SelectionState, cell: Cell): boolean =>
  isMyTurn && newLetterCell !== null && grid[cell.row][cell.column] !== ""

export function canSelectCell(state: SelectionState, cell: Cell): boolean {
  if (!canTrace(state, cell)) return false
  const { selectedCells } = state
  if (selectedCells.length === 0) return true
  return isOrthogonalStep(selectedCells[selectedCells.length - 1], cell)
}

// A tap. Returns the next selection, or the same array when nothing changes.
// Tapping the last-selected cell pops it (undo a misstep); tapping another
// selected cell does nothing.
export function tapCell(state: SelectionState, cell: Cell): Cell[] {
  const { selectedCells } = state
  if (selectedCells.some((c) => sameCell(c, cell))) {
    const last = selectedCells[selectedCells.length - 1]
    return sameCell(last, cell) ? selectedCells.slice(0, -1) : selectedCells
  }
  return canSelectCell(state, cell) ? [...selectedCells, cell] : selectedCells
}

// The finger passing over a cell during a drag. Returns the next selection, or
// the same array when nothing changes. Appends an orthogonally adjacent cell,
// pops the last one when dragging back onto the one before it, and ignores
// everything else (the cell under the finger, cells already used, jumps).
export function dragOverCell(state: SelectionState, cell: Cell): Cell[] {
  const { selectedCells: prev } = state
  if (!canTrace(state, cell)) return prev
  if (prev.length === 0) return [cell]
  const last = prev[prev.length - 1]
  if (sameCell(last, cell)) return prev
  if (prev.length >= 2 && sameCell(prev[prev.length - 2], cell)) return prev.slice(0, -1)
  if (prev.some((c) => sameCell(c, cell))) return prev
  return isOrthogonalStep(last, cell) ? [...prev, cell] : prev
}

// Checked before a word is sent. Returns the message to show, or null when the
// selection can be submitted.
export function validateSelection(selectedCells: Cell[], newLetterCell: Cell | null): string | null {
  if (selectedCells.length < 2) return "Word must be at least 2 letters long"
  if (!newLetterCell) return "You must place a new letter"
  if (!selectedCells.some((c) => sameCell(c, newLetterCell))) return "Must use the new letter you added"

  const visited = new Set<string>()
  for (const cell of selectedCells) {
    const key = `${cell.row}-${cell.column}`
    if (visited.has(key)) return "Cannot use the same letter twice"
    visited.add(key)
  }

  for (let i = 1; i < selectedCells.length; i++) {
    if (!isOrthogonalStep(selectedCells[i - 1], selectedCells[i])) return "Letters must be connected"
  }
  return null
}
