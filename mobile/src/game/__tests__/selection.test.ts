import { describe, expect, it } from "@jest/globals"

import type { Cell } from "@/game/game-context"
import {
  canSelectCell,
  dragOverCell,
  isOrthogonalStep,
  tapCell,
  validateSelection,
  wordOf,
  type SelectionState
} from "@/game/selection"

// Row 2 is the starting word; this turn's letter "S" was placed at (1, 2).
//   . . . . .
//   . . S . .
//   H O U S E
//   . . . . .
//   . . . . .
const grid = (): string[][] => [
  ["", "", "", "", ""],
  ["", "", "S", "", ""],
  ["H", "O", "U", "S", "E"],
  ["", "", "", "", ""],
  ["", "", "", "", ""]
]

const c = (row: number, column: number): Cell => ({ row, column })
const NEW = c(1, 2)

const state = (selectedCells: Cell[] = [], overrides: Partial<SelectionState> = {}): SelectionState => ({
  grid: grid(),
  selectedCells,
  newLetterCell: NEW,
  isMyTurn: true,
  ...overrides
})

describe("isOrthogonalStep", () => {
  it.each([
    [c(2, 2), c(1, 2), true],
    [c(2, 2), c(3, 2), true],
    [c(2, 2), c(2, 1), true],
    [c(2, 2), c(2, 3), true],
    [c(2, 2), c(1, 1), false],
    [c(2, 2), c(3, 3), false],
    [c(2, 2), c(2, 2), false],
    [c(2, 0), c(2, 2), false]
  ])("%o → %o is %s", (a, b, expected) => {
    expect(isOrthogonalStep(a, b)).toBe(expected)
  })
})

describe("wordOf", () => {
  it("reads the letters of the selected path in order", () => {
    expect(wordOf([c(2, 0), c(2, 1), c(2, 2), c(1, 2)], grid())).toBe("HOUS")
  })
})

describe("canSelectCell", () => {
  it("allows nothing until this turn's letter is placed", () => {
    expect(canSelectCell(state([], { newLetterCell: null }), c(2, 0))).toBe(false)
  })

  it("allows nothing on the opponent's turn", () => {
    expect(canSelectCell(state([], { isMyTurn: false }), c(2, 0))).toBe(false)
  })

  it("never allows an empty cell", () => {
    expect(canSelectCell(state(), c(0, 0))).toBe(false)
  })

  it("allows any letter as the first cell", () => {
    expect(canSelectCell(state(), c(2, 4))).toBe(true)
  })

  it("allows an orthogonal neighbour of the last cell", () => {
    expect(canSelectCell(state([c(2, 2)]), c(1, 2))).toBe(true)
    expect(canSelectCell(state([c(2, 2)]), c(2, 3))).toBe(true)
  })

  it("refuses a diagonal or a jump", () => {
    expect(canSelectCell(state([c(2, 1)]), c(1, 2))).toBe(false)
    expect(canSelectCell(state([c(2, 0)]), c(2, 2))).toBe(false)
  })
})

describe("tapCell", () => {
  it("appends a selectable cell", () => {
    expect(tapCell(state([c(2, 2)]), c(1, 2))).toEqual([c(2, 2), c(1, 2)])
  })

  it("pops the last cell when it is tapped again", () => {
    expect(tapCell(state([c(2, 2), c(1, 2)]), c(1, 2))).toEqual([c(2, 2)])
  })

  it("ignores a tap on an earlier selected cell", () => {
    const selected = [c(2, 1), c(2, 2), c(1, 2)]
    expect(tapCell(state(selected), c(2, 1))).toBe(selected)
  })

  it("ignores a cell that can't be selected, returning the same array", () => {
    const selected = [c(2, 2)]
    expect(tapCell(state(selected), c(1, 1))).toBe(selected)
    expect(tapCell(state(selected, { newLetterCell: null }), c(1, 2))).toBe(selected)
  })
})

describe("dragOverCell", () => {
  it("starts the path on the first letter", () => {
    expect(dragOverCell(state(), c(2, 0))).toEqual([c(2, 0)])
  })

  it("appends an orthogonally adjacent cell", () => {
    expect(dragOverCell(state([c(2, 1)]), c(2, 2))).toEqual([c(2, 1), c(2, 2)])
  })

  it("pops the last cell when dragging back onto the one before it", () => {
    expect(dragOverCell(state([c(2, 1), c(2, 2)]), c(2, 1))).toEqual([c(2, 1)])
  })

  it.each([
    ["the cell under the finger", [c(2, 1), c(2, 2)], c(2, 2)],
    ["a cell used earlier in the path", [c(2, 1), c(2, 2), c(1, 2), c(1, 1)], c(2, 1)],
    ["a diagonal", [c(2, 1)], c(1, 2)],
    ["a jump", [c(2, 0)], c(2, 2)],
    ["an empty cell", [c(2, 2)], c(3, 2)]
  ])("ignores %s, returning the same array", (_name, selected, cell) => {
    // (1, 1) is empty in the grid, so the "used earlier" case sets it first.
    const g = grid()
    g[1][1] = "A"
    const s = state(selected, { grid: g })
    expect(dragOverCell(s, cell)).toBe(selected)
  })

  it("does nothing before the letter is placed or on the opponent's turn", () => {
    expect(dragOverCell(state([], { newLetterCell: null }), c(2, 0))).toEqual([])
    expect(dragOverCell(state([], { isMyTurn: false }), c(2, 0))).toEqual([])
  })

  it("chains a fast drag fed its own output", () => {
    let s = state()
    for (const cell of [c(2, 0), c(2, 1), c(2, 2), c(1, 2)]) {
      s = { ...s, selectedCells: dragOverCell(s, cell) }
    }
    expect(wordOf(s.selectedCells, s.grid)).toBe("HOUS")
  })
})

describe("validateSelection", () => {
  it("accepts a connected path through the new letter", () => {
    expect(validateSelection([c(2, 0), c(2, 1), c(2, 2), c(1, 2)], NEW)).toBeNull()
  })

  it.each([
    ["fewer than 2 letters", [NEW], NEW, "Word must be at least 2 letters long"],
    ["no new letter placed", [c(2, 0), c(2, 1)], null, "You must place a new letter"],
    ["a path without the new letter", [c(2, 0), c(2, 1)], NEW, "Must use the new letter you added"],
    ["a cell used twice", [c(2, 2), c(1, 2), c(2, 2)], NEW, "Cannot use the same letter twice"],
    ["a jump", [c(2, 0), c(2, 2), c(1, 2)], NEW, "Letters must be connected"],
    // Selection never produces a diagonal, but the server would refuse one,
    // so the client check is orthogonal too (it used to accept diagonals).
    ["a diagonal step", [c(2, 1), c(1, 2)], NEW, "Letters must be connected"]
  ])("refuses %s", (_name, cells, newLetter, message) => {
    expect(validateSelection(cells, newLetter)).toBe(message)
  })
})
