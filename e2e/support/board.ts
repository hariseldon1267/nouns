// A deterministic board for gameplay specs. `api.fillGrid()` loads it into a live
// game so a word can be played immediately instead of building a board turn by
// turn. Exactly two cells are empty — [0][0] and [4][4] — so after one scripted
// word from each player the board is full and the game ends.
export const SCRIPTED_GRID = [
  ["", "A", "T", "S", "E"],
  ["B", "E", "D", "R", "N"],
  ["P", "I", "N", "T", "O"],
  ["L", "O", "T", "I", "C"],
  ["R", "A", "D", "O", ""]
]

// Scores loaded with the grid. Player 1 leads, so when the board fills after
// CAT (+3) and DOG (+3) player 1 wins 48–45.
export const SCRIPTED_SCORES = { player1: 45, player2: 42 }

export type CellRef = readonly [row: number, col: number]

export interface ScriptedWord {
  word: string
  // The single new letter placed this turn.
  place: { cell: CellRef; letter: string }
  // Cells traced to spell the word, in order (must include the placed cell).
  path: CellRef[]
}

// C placed in the top-left gap, then C-A-T along the top row.
export const CAT: ScriptedWord = {
  word: "CAT",
  place: { cell: [0, 0], letter: "C" },
  path: [
    [0, 0],
    [0, 1],
    [0, 2]
  ]
}

// G placed in the bottom-right gap, then D-O-G along the bottom row.
export const DOG: ScriptedWord = {
  word: "DOG",
  place: { cell: [4, 4], letter: "G" },
  path: [
    [4, 2],
    [4, 3],
    [4, 4]
  ]
}

// ---- Moves the server rejects (word-validation spec) ----

// C placed in the top-left gap, then C-B-P down the left column: not a word.
export const NOT_A_WORD: ScriptedWord = {
  word: "CBP",
  place: { cell: [0, 0], letter: "C" },
  path: [
    [0, 0],
    [1, 0],
    [2, 0]
  ]
}

// N placed in the bottom-right gap, then R-A-D-O-N along the bottom row. A real
// word, used as the game's starting word to test that it can't be played again.
export const RADON: ScriptedWord = {
  word: "RADON",
  place: { cell: [4, 4], letter: "N" },
  path: [
    [4, 0],
    [4, 1],
    [4, 2],
    [4, 3],
    [4, 4]
  ]
}

// A-T along the top row: existing letters only, no gap filled.
export const AT_PATH: CellRef[] = [
  [0, 1],
  [0, 2]
]
