/**
 * validateMove() — server-side move validation
 *
 * Every submitted move is checked against the server's own grid: the new letter
 * goes into an empty cell, the traced cells form an orthogonal chain through
 * it, and the word's other letters match what's already on the board. The
 * returned grid is built from the server's copy, never the client's.
 */

import { MOVE_ERRORS, validateMove } from '../moveValidation';

// HELLO across the middle row, everything else empty.
const GRID = [
  ['', '', '', '', ''],
  ['', '', '', '', ''],
  ['H', 'E', 'L', 'L', 'O'],
  ['', '', '', '', ''],
  ['', '', '', '', '']
];

// W placed under the O, traced L-O-W.
const LOW = {
  word: 'LOW',
  selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }, { row: 3, column: 4 }],
  newLetterCell: { row: 3, column: 4 }
};

const rejection = (move: Parameters<typeof validateMove>[1]) => {
  const result = validateMove(GRID, move);
  return result.ok === false ? result.reason : null;
};

describe('validateMove()', () => {
  describe('a legal move', () => {
    it('returns the word, the traced cells and the grid with the new letter placed', () => {
      const result = validateMove(GRID, LOW);

      expect(result).toEqual({
        ok: true,
        word: 'LOW',
        cells: LOW.selectedCells,
        newLetterCell: LOW.newLetterCell,
        grid: [
          ['', '', '', '', ''],
          ['', '', '', '', ''],
          ['H', 'E', 'L', 'L', 'O'],
          ['', '', '', '', 'W'],
          ['', '', '', '', '']
        ]
      });
    });

    it('does not modify the grid it was given', () => {
      const before = JSON.stringify(GRID);
      validateMove(GRID, LOW);
      expect(JSON.stringify(GRID)).toBe(before);
    });

    it('accepts a lowercase word and returns it uppercase', () => {
      const result = validateMove(GRID, { ...LOW, word: 'low' });
      expect(result.ok && result.word).toBe('LOW');
      expect(result.ok && result.grid[3][4]).toBe('W');
    });

    it('accepts the new letter at the start of the word', () => {
      // S placed above the H, traced S-H-E
      const result = validateMove(GRID, {
        word: 'SHE',
        selectedCells: [{ row: 1, column: 0 }, { row: 2, column: 0 }, { row: 2, column: 1 }],
        newLetterCell: { row: 1, column: 0 }
      });
      expect(result.ok && result.grid[1][0]).toBe('S');
    });

    it('ignores extra fields on the cells', () => {
      const result = validateMove(GRID, {
        ...LOW,
        selectedCells: LOW.selectedCells.map((c) => ({ ...c, letter: 'Z' }))
      });
      expect(result.ok && result.cells).toEqual(LOW.selectedCells);
    });
  });

  describe('rejects', () => {
    it('fewer than two cells', () => {
      expect(rejection({ ...LOW, selectedCells: [LOW.newLetterCell], word: 'W' })).toBe(MOVE_ERRORS.tooShort);
    });

    it('a missing cell list', () => {
      expect(rejection({ ...LOW, selectedCells: undefined })).toBe(MOVE_ERRORS.tooShort);
    });

    it('a move with no new letter', () => {
      expect(rejection({ ...LOW, newLetterCell: undefined })).toBe(MOVE_ERRORS.noNewLetter);
      expect(rejection({ ...LOW, newLetterCell: null })).toBe(MOVE_ERRORS.noNewLetter);
    });

    it('a new letter that is not part of the word', () => {
      expect(
        rejection({
          word: 'LO',
          selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }],
          newLetterCell: { row: 3, column: 4 }
        })
      ).toBe(MOVE_ERRORS.newLetterUnused);
    });

    it('a cell used twice', () => {
      expect(
        rejection({
          word: 'OWO',
          selectedCells: [{ row: 2, column: 4 }, { row: 3, column: 4 }, { row: 2, column: 4 }],
          newLetterCell: { row: 3, column: 4 }
        })
      ).toBe(MOVE_ERRORS.repeatedCell);
    });

    it('cells that are not next to each other', () => {
      expect(
        rejection({
          word: 'HOW',
          selectedCells: [{ row: 2, column: 0 }, { row: 2, column: 4 }, { row: 3, column: 4 }],
          newLetterCell: { row: 3, column: 4 }
        })
      ).toBe(MOVE_ERRORS.notConnected);
    });

    it('diagonal steps (selection is orthogonal only)', () => {
      expect(
        rejection({
          word: 'LW',
          selectedCells: [{ row: 2, column: 3 }, { row: 3, column: 4 }],
          newLetterCell: { row: 3, column: 4 }
        })
      ).toBe(MOVE_ERRORS.notConnected);
    });

    it('a word whose letters differ from the board', () => {
      expect(rejection({ ...LOW, word: 'XOW' })).toBe(MOVE_ERRORS.wordMismatch);
    });

    it('a word longer or shorter than the traced cells', () => {
      expect(rejection({ ...LOW, word: 'LOWS' })).toBe(MOVE_ERRORS.wordMismatch);
      expect(rejection({ ...LOW, word: 'LO' })).toBe(MOVE_ERRORS.wordMismatch);
    });

    it('a word that is not a string', () => {
      expect(rejection({ ...LOW, word: ['L', 'O', 'W'] })).toBe(MOVE_ERRORS.wordMismatch);
    });

    it('a traced cell that is empty on the board', () => {
      // Traces an empty cell after the new W
      expect(
        rejection({
          word: 'LOWS',
          selectedCells: [...LOW.selectedCells, { row: 4, column: 4 }],
          newLetterCell: LOW.newLetterCell
        })
      ).toBe(MOVE_ERRORS.wordMismatch);
    });

    it('a new letter placed on a cell that already has one', () => {
      expect(
        rejection({
          word: 'LA',
          selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }],
          newLetterCell: { row: 2, column: 4 }
        })
      ).toBe(MOVE_ERRORS.invalid);
    });

    it('a new letter that is not A–Z', () => {
      expect(rejection({ ...LOW, word: 'LO1' })).toBe(MOVE_ERRORS.invalid);
    });

    it('cells outside the board or not whole numbers', () => {
      expect(rejection({ ...LOW, selectedCells: [{ row: 5, column: 0 }, LOW.newLetterCell] })).toBe(MOVE_ERRORS.invalid);
      expect(rejection({ ...LOW, selectedCells: [{ row: 1.5, column: 0 }, LOW.newLetterCell] })).toBe(MOVE_ERRORS.invalid);
      expect(rejection({ ...LOW, selectedCells: ['2-3', LOW.newLetterCell] })).toBe(MOVE_ERRORS.invalid);
      expect(rejection({ ...LOW, newLetterCell: { row: -1, column: 4 } })).toBe(MOVE_ERRORS.invalid);
    });
  });
});
