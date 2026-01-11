import { calculateEloExpectedScore, calculateNewEloRatings } from '../utils';

describe('Elo Rating Calculations', () => {
  describe('calculateEloExpectedScore', () => {
    it('should return 0.5 for equal ratings', () => {
      const result = calculateEloExpectedScore(1000, 1000);
      expect(result).toBe(0.5);
    });

    it('should return higher probability for higher rated player', () => {
      const result = calculateEloExpectedScore(1200, 1000);
      expect(result).toBeGreaterThan(0.5);
      expect(result).toBeLessThan(1);
    });

    it('should return lower probability for lower rated player', () => {
      const result = calculateEloExpectedScore(800, 1000);
      expect(result).toBeLessThan(0.5);
      expect(result).toBeGreaterThan(0);
    });

    it('should be approximately 0.76 for +200 rating difference', () => {
      // Standard Elo: +200 points = ~76% win probability
      const result = calculateEloExpectedScore(1200, 1000);
      expect(result).toBeCloseTo(0.76, 2);
    });

    it('should be symmetric (probabilities sum to 1)', () => {
      const player1Expected = calculateEloExpectedScore(1100, 900);
      const player2Expected = calculateEloExpectedScore(900, 1100);
      expect(player1Expected + player2Expected).toBeCloseTo(1, 10);
    });
  });

  describe('calculateNewEloRatings', () => {
    describe('Equal ratings (1000 vs 1000)', () => {
      it('should increase winner rating and decrease loser rating equally', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(1000, 1000);

        expect(winnerNewRating).toBe(1016); // 1000 + 32 * (1 - 0.5) = 1016
        expect(loserNewRating).toBe(984);   // 1000 + 32 * (0 - 0.5) = 984
        expect(winnerNewRating - 1000).toBe(1000 - loserNewRating);
      });
    });

    describe('Unequal ratings', () => {
      it('should give smaller gains when favorite wins', () => {
        // Higher rated player (1200) beats lower rated (1000)
        const { winnerNewRating } = calculateNewEloRatings(1200, 1000);
        const ratingGain = winnerNewRating - 1200;

        expect(ratingGain).toBeLessThan(16); // Less than half of K-factor
        expect(ratingGain).toBeGreaterThan(0);
      });

      it('should give larger gains when underdog wins', () => {
        // Lower rated player (1000) beats higher rated (1200)
        const { winnerNewRating } = calculateNewEloRatings(1000, 1200);
        const ratingGain = winnerNewRating - 1000;

        expect(ratingGain).toBeGreaterThan(16); // More than half of K-factor
      });

      it('should have symmetric rating changes (sum to 0)', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(1100, 900);

        const winnerChange = winnerNewRating - 1100;
        const loserChange = loserNewRating - 900;

        expect(winnerChange + loserChange).toBe(0);
      });
    });

    describe('Custom K-factor', () => {
      it('should use default K-factor of 32', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(1000, 1000);
        expect(winnerNewRating - loserNewRating).toBe(32); // Total change = K-factor
      });

      it('should respect custom K-factor', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(1000, 1000, 16);
        expect(winnerNewRating).toBe(1008); // 1000 + 16 * (1 - 0.5) = 1008
        expect(loserNewRating).toBe(992);   // 1000 + 16 * (0 - 0.5) = 992
      });

      it('should handle high K-factor', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(1000, 1000, 64);
        expect(winnerNewRating).toBe(1032);
        expect(loserNewRating).toBe(968);
      });
    });

    describe('Edge cases', () => {
      it('should handle very low ratings', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(100, 100);
        expect(winnerNewRating).toBe(116);
        expect(loserNewRating).toBe(84);
      });

      it('should handle very high ratings', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(2800, 2800);
        expect(winnerNewRating).toBe(2816);
        expect(loserNewRating).toBe(2784);
      });

      it('should handle extreme rating differences', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(2000, 500);

        // Favorite winning against weak opponent gains almost nothing
        expect(winnerNewRating - 2000).toBeLessThan(1);
        // Weak player losing to much stronger loses almost nothing
        expect(Math.abs(loserNewRating - 500)).toBeLessThan(1);
      });

      it('should round to nearest integer', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(1000, 1050);

        expect(Number.isInteger(winnerNewRating)).toBe(true);
        expect(Number.isInteger(loserNewRating)).toBe(true);
      });
    });

    describe('Real-world game scenarios', () => {
      it('should handle guest (1000) beating experienced player (1200)', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(1000, 1200);

        // Underdog wins - should gain significant points
        expect(winnerNewRating).toBeGreaterThan(1020);
        expect(winnerNewRating).toBe(1024); // Expected: ~24 points

        // Favorite loses - should lose significant points
        expect(loserNewRating).toBeLessThan(1180);
        expect(loserNewRating).toBe(1176); // Expected: ~24 points
      });

      it('should handle experienced player (1200) beating guest (1000)', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(1200, 1000);

        // Favorite wins - should gain few points
        expect(winnerNewRating - 1200).toBeLessThan(10);
        expect(winnerNewRating).toBe(1208);

        // Underdog loses - should lose few points
        expect(1000 - loserNewRating).toBeLessThan(10);
        expect(loserNewRating).toBe(992);
      });

      it('should handle two guests with equal ratings', () => {
        const { winnerNewRating, loserNewRating } = calculateNewEloRatings(1000, 1000);

        expect(winnerNewRating).toBe(1016);
        expect(loserNewRating).toBe(984);
      });
    });
  });
});
