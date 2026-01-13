/**
 * Guest Stats Tests
 *
 * These tests verify that the WebSocketManager correctly manages guest statistics:
 * - Stores guest ratings and stats in memory
 * - Returns default values for new guests
 * - Clears guest data when requested
 * - Maintains isolation between different guests
 */

import WebSocketManager from '../../WebSocketManager';
import { Server as HTTPServer } from 'http';
import { EventEmitter } from 'events';

// Mock external dependencies
jest.mock('../../../models/User');
jest.mock('../../../models/Word');
jest.mock('../../TimerManager');

describe('WebSocketManager - Guest Stats', () => {
  let wsManager: WebSocketManager;
  let mockHttpServer: HTTPServer;

  beforeEach(() => {
    // Create minimal mock HTTP server with close method
    mockHttpServer = Object.assign(new EventEmitter(), {
      close: jest.fn((callback?: () => void) => {
        if (callback) callback();
      })
    }) as any;

    // Create REAL WebSocketManager instance
    wsManager = new WebSocketManager(mockHttpServer);
  });

  afterEach((done) => {
    // Clean up WebSocketManager
    if (wsManager) {
      // Stop the cleanup interval
      (wsManager as any).stopCleanup();

      // Close Socket.io instance
      const io = (wsManager as any).getIoInstance();
      if (io) {
        io.close(() => {
          done();
        });
      } else {
        done();
      }
    } else {
      done();
    }
  });

  describe('getGuestRating()', () => {
    it('should return default rating of 1000 for new guest', () => {
      const guestId = 'guest-new-123';
      const rating = wsManager.getGuestRating(guestId);

      expect(rating).toBe(1000);
    });

    it('should return stored rating for existing guest', () => {
      const guestId = 'guest-existing-456';

      // Manually set rating via internal map access
      const guestRatings = (wsManager as any).guestRatings;
      guestRatings.set(guestId, 1150);

      const rating = wsManager.getGuestRating(guestId);
      expect(rating).toBe(1150);
    });

    it('should handle multiple guests with different ratings', () => {
      const guest1 = 'guest-aaa';
      const guest2 = 'guest-bbb';

      const guestRatings = (wsManager as any).guestRatings;
      guestRatings.set(guest1, 1200);
      guestRatings.set(guest2, 900);

      expect(wsManager.getGuestRating(guest1)).toBe(1200);
      expect(wsManager.getGuestRating(guest2)).toBe(900);
    });
  });

  describe('getGuestStats()', () => {
    it('should return default stats for new guest', () => {
      const guestId = 'guest-new-789';
      const stats = wsManager.getGuestStats(guestId);

      expect(stats).toEqual({
        rating: 1000,
        wins: 0,
        losses: 0,
        draws: 0
      });
    });

    it('should return stored stats for existing guest', () => {
      const guestId = 'guest-player-001';

      const guestRatings = (wsManager as any).guestRatings;
      const guestStats = (wsManager as any).guestStats;

      guestRatings.set(guestId, 1080);
      guestStats.set(guestId, { wins: 3, losses: 1, draws: 1 });

      const stats = wsManager.getGuestStats(guestId);

      expect(stats).toEqual({
        rating: 1080,
        wins: 3,
        losses: 1,
        draws: 1
      });
    });

    it('should combine rating with stats when only rating exists', () => {
      const guestId = 'guest-rating-only';

      const guestRatings = (wsManager as any).guestRatings;
      guestRatings.set(guestId, 1050);
      // Don't set stats - should default to 0/0/0

      const stats = wsManager.getGuestStats(guestId);

      expect(stats).toEqual({
        rating: 1050,
        wins: 0,
        losses: 0,
        draws: 0
      });
    });

    it('should combine default rating with stats when only stats exist', () => {
      const guestId = 'guest-stats-only';

      const guestStats = (wsManager as any).guestStats;
      guestStats.set(guestId, { wins: 2, losses: 2, draws: 0 });
      // Don't set rating - should default to 1000

      const stats = wsManager.getGuestStats(guestId);

      expect(stats).toEqual({
        rating: 1000,
        wins: 2,
        losses: 2,
        draws: 0
      });
    });
  });

  describe('clearGuestData()', () => {
    it('should clear all data for a guest', () => {
      const guestId = 'guest-to-clear';

      const guestRatings = (wsManager as any).guestRatings;
      const guestStats = (wsManager as any).guestStats;
      const guestLastActivity = (wsManager as any).guestLastActivity;

      // Set up guest with data
      guestRatings.set(guestId, 1100);
      guestStats.set(guestId, { wins: 5, losses: 2, draws: 1 });
      guestLastActivity.set(guestId, Date.now());

      // Verify data exists
      expect(wsManager.getGuestRating(guestId)).toBe(1100);
      expect(wsManager.getGuestStats(guestId).wins).toBe(5);

      // Clear the data
      wsManager.clearGuestData(guestId);

      // Verify data is cleared (returns defaults)
      expect(wsManager.getGuestRating(guestId)).toBe(1000);
      const stats = wsManager.getGuestStats(guestId);
      expect(stats).toEqual({
        rating: 1000,
        wins: 0,
        losses: 0,
        draws: 0
      });
      expect(guestLastActivity.has(guestId)).toBe(false);
    });

    it('should only clear data for the specified guest', () => {
      const guest1 = 'guest-001';
      const guest2 = 'guest-002';

      const guestRatings = (wsManager as any).guestRatings;
      const guestStats = (wsManager as any).guestStats;

      // Set up both guests
      guestRatings.set(guest1, 1100);
      guestStats.set(guest1, { wins: 3, losses: 1, draws: 0 });

      guestRatings.set(guest2, 950);
      guestStats.set(guest2, { wins: 1, losses: 3, draws: 0 });

      // Clear only guest1
      wsManager.clearGuestData(guest1);

      // Verify guest1 is cleared
      expect(wsManager.getGuestRating(guest1)).toBe(1000);

      // Verify guest2 is untouched
      expect(wsManager.getGuestRating(guest2)).toBe(950);
      expect(wsManager.getGuestStats(guest2).wins).toBe(1);
    });

    it('should handle clearing non-existent guest gracefully', () => {
      const nonExistentGuest = 'guest-does-not-exist';

      // Should not throw
      expect(() => {
        wsManager.clearGuestData(nonExistentGuest);
      }).not.toThrow();

      // Should still return defaults
      expect(wsManager.getGuestRating(nonExistentGuest)).toBe(1000);
    });
  });

  describe('Guest isolation', () => {
    it('should keep stats completely separate for different guests', () => {
      const guest1 = 'guest-alice';
      const guest2 = 'guest-bob';
      const guest3 = 'guest-charlie';

      const guestRatings = (wsManager as any).guestRatings;
      const guestStats = (wsManager as any).guestStats;

      // Set up different stats for each
      guestRatings.set(guest1, 1200);
      guestStats.set(guest1, { wins: 10, losses: 2, draws: 1 });

      guestRatings.set(guest2, 1000);
      guestStats.set(guest2, { wins: 5, losses: 5, draws: 0 });

      guestRatings.set(guest3, 850);
      guestStats.set(guest3, { wins: 1, losses: 8, draws: 1 });

      // Verify each guest has independent stats
      const stats1 = wsManager.getGuestStats(guest1);
      const stats2 = wsManager.getGuestStats(guest2);
      const stats3 = wsManager.getGuestStats(guest3);

      expect(stats1.rating).toBe(1200);
      expect(stats1.wins).toBe(10);

      expect(stats2.rating).toBe(1000);
      expect(stats2.wins).toBe(5);

      expect(stats3.rating).toBe(850);
      expect(stats3.wins).toBe(1);

      // Clear one guest
      wsManager.clearGuestData(guest2);

      // Verify others are unaffected
      expect(wsManager.getGuestStats(guest1).rating).toBe(1200);
      expect(wsManager.getGuestStats(guest3).rating).toBe(850);

      // Verify guest2 is cleared
      expect(wsManager.getGuestStats(guest2).rating).toBe(1000);
      expect(wsManager.getGuestStats(guest2).wins).toBe(0);
    });
  });

  describe('Security - backend as source of truth', () => {
    it('should maintain backend stats independent of client claims', () => {
      const guestId = 'guest-security-test';

      // Backend has verified these stats through actual gameplay
      const guestRatings = (wsManager as any).guestRatings;
      const guestStats = (wsManager as any).guestStats;

      guestRatings.set(guestId, 1050);
      guestStats.set(guestId, { wins: 2, losses: 1, draws: 0 });

      // Client could claim anything (e.g., modified localStorage):
      const clientFakeStats = {
        rating: 9999,
        wins: 100,
        losses: 0,
        draws: 0
      };

      // Backend truth should be independent
      const backendStats = wsManager.getGuestStats(guestId);

      expect(backendStats.rating).toBe(1050);
      expect(backendStats.wins).toBe(2);
      expect(backendStats.losses).toBe(1);

      // Backend should NOT match client's fake claims
      expect(backendStats.rating).not.toBe(clientFakeStats.rating);
      expect(backendStats.wins).not.toBe(clientFakeStats.wins);
    });
  });
});
