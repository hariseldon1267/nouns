import { ratingChange, ratingChangesForResult, ratingOutcomes } from '../elo';

describe('Elo (shared by the pre-game preview and game results)', () => {
  describe('draws', () => {
    it('between equal ratings change nothing', () => {
      expect(ratingChangesForResult(1000, 1000, 'draw')).toEqual({ player1Change: 0, player2Change: 0 });
      expect(ratingOutcomes(1000, 1000).draw).toBe(0);
    });

    it('between unequal ratings: the lower-rated player gains, the higher loses the same amount', () => {
      const { player1Change: low, player2Change: high } = ratingChangesForResult(1000, 1200, 'draw');

      expect(low).toBe(8); // 32 × (0.5 − 0.24)
      expect(high).toBe(-8);
    });

    it('move ratings more the bigger the gap', () => {
      expect(ratingChange(1000, 1400, 0.5)).toBeGreaterThan(ratingChange(1000, 1200, 0.5));
    });
  });

  describe('wins and losses', () => {
    it('are ±16 between equal ratings', () => {
      expect(ratingChangesForResult(1000, 1000, 'player1Wins')).toEqual({ player1Change: 16, player2Change: -16 });
      expect(ratingChangesForResult(1000, 1000, 'player2Wins')).toEqual({ player1Change: -16, player2Change: 16 });
    });

    it('reward an upset more than an expected win', () => {
      expect(ratingChange(1000, 1200, 1)).toBeGreaterThan(ratingChange(1200, 1000, 1));
    });
  });

  describe('rounding', () => {
    it('never gives -0', () => {
      expect(Object.is(ratingChange(1000, 1000, 0.5), 0)).toBe(true);
      expect(Object.is(ratingChange(1000, 1001, 0.5), 0)).toBe(true);
    });

    it('keeps both sides equal and opposite across many rating gaps', () => {
      for (let gap = 0; gap <= 800; gap += 7) {
        for (const result of ['player1Wins', 'player2Wins', 'draw'] as const) {
          const { player1Change, player2Change } = ratingChangesForResult(1000 + gap, 1000, result);
          expect(player1Change + player2Change).toBe(0);
        }
      }
    });
  });

  describe('preview equals result', () => {
    it.each([
      [1000, 1000],
      [1000, 1200],
      [1200, 1000],
      [1500, 1013],
      [987, 1004]
    ])('for %i vs %i, each outcome', (p1, p2) => {
      const preview = { player1: ratingOutcomes(p1, p2), player2: ratingOutcomes(p2, p1) };

      expect(ratingChangesForResult(p1, p2, 'player1Wins')).toEqual({
        player1Change: preview.player1.win,
        player2Change: preview.player2.loss
      });
      expect(ratingChangesForResult(p1, p2, 'player2Wins')).toEqual({
        player1Change: preview.player1.loss,
        player2Change: preview.player2.win
      });
      expect(ratingChangesForResult(p1, p2, 'draw')).toEqual({
        player1Change: preview.player1.draw,
        player2Change: preview.player2.draw
      });
    });
  });
});
