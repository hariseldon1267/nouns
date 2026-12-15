// Server-side validation of a submitted move. The client's own checks
// (mobile/src/game/game-context.tsx) are only a convenience: everything here is
// checked against the server's grid, and the new grid is built from it, so a
// modified client can't rewrite the board or claim letters that aren't there.

export interface Cell {
  row: number
  column: number
}

export interface SubmittedMove {
  word: unknown
  selectedCells: unknown
  newLetterCell: unknown
}

export type MoveResult =
  | { ok: true; word: string; cells: Cell[]; newLetterCell: Cell; grid: string[][] }
  | { ok: false; reason: string }

// Messages match the client's where the client has the same check, so a player
// sees the same text whichever side catches it.
export const MOVE_ERRORS = {
  tooShort: "Word must be at least 2 letters long",
  noNewLetter: "You must place a new letter",
  newLetterUnused: "Must use the new letter you added",
  repeatedCell: "Cannot use the same letter twice",
  notConnected: "Letters must be connected",
  wordMismatch: "Word doesn't match selection",
  invalid: "Invalid move"
} as const

const LETTER = /^[A-Z]$/

function isCell(value: unknown, size: number): value is Cell {
  if (typeof value !== "object" || value === null) return false
  const { row, column } = value as Record<string, unknown>
  return (
    Number.isInteger(row) &&
    Number.isInteger(column) &&
    (row as number) >= 0 &&
    (row as number) < size &&
    (column as number) >= 0 &&
    (column as number) < size
  )
}

const sameCell = (a: Cell, b: Cell) => a.row === b.row && a.column === b.column

// Orthogonal neighbours only, like tile selection in the client.
const adjacent = (a: Cell, b: Cell) => Math.abs(a.row - b.row) + Math.abs(a.column - b.column) === 1

export function validateMove(grid: string[][], move: SubmittedMove): MoveResult {
  const size = grid.length
  const fail = (reason: string): MoveResult => ({ ok: false, reason })

  if (!Array.isArray(move.selectedCells) || move.selectedCells.length < 2) return fail(MOVE_ERRORS.tooShort)
  if (!move.selectedCells.every((c) => isCell(c, size))) return fail(MOVE_ERRORS.invalid)
  const cells = (move.selectedCells as Cell[]).map(({ row, column }) => ({ row, column }))

  if (move.newLetterCell == null) return fail(MOVE_ERRORS.noNewLetter)
  if (!isCell(move.newLetterCell, size)) return fail(MOVE_ERRORS.invalid)
  const newCell = { row: move.newLetterCell.row, column: move.newLetterCell.column }

  // The new letter goes into an empty cell; anything else overwrites the board.
  if (grid[newCell.row][newCell.column] !== "") return fail(MOVE_ERRORS.invalid)

  const newIndex = cells.findIndex((c) => sameCell(c, newCell))
  if (newIndex === -1) return fail(MOVE_ERRORS.newLetterUnused)

  if (new Set(cells.map((c) => `${c.row}-${c.column}`)).size !== cells.length) return fail(MOVE_ERRORS.repeatedCell)

  for (let i = 1; i < cells.length; i++) {
    if (!adjacent(cells[i - 1], cells[i])) return fail(MOVE_ERRORS.notConnected)
  }

  if (typeof move.word !== "string" || move.word.length !== cells.length) return fail(MOVE_ERRORS.wordMismatch)
  const word = move.word.toUpperCase()

  const newLetter = word[newIndex]
  if (!LETTER.test(newLetter)) return fail(MOVE_ERRORS.invalid)

  // Every other letter of the word must already be on the board, in that cell.
  const matches = cells.every((c, i) => i === newIndex || grid[c.row][c.column].toUpperCase() === word[i])
  if (!matches) return fail(MOVE_ERRORS.wordMismatch)

  const next = grid.map((row) => [...row])
  next[newCell.row][newCell.column] = newLetter
  return { ok: true, word, cells, newLetterCell: newCell, grid: next }
}
