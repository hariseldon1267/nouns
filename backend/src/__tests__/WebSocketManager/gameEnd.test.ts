/**
 * WebSocketManager Game End Tests
 *
 * PURPOSE:
 * These tests verify what happens when a game ends - either naturally (board full)
 * or prematurely (player quits). The most critical aspect is Elo rating calculations.
 *
 * WHAT WE'RE TESTING:
 * - checkGameEnd() - Detect when board is full, calculate winner
 * - updateUserStats() - Update Elo ratings for all player types (registered vs guest)
 * - handleQuitGame() - Handle player quitting mid-game
 *
 * WHY THESE TESTS MATTER:
 * Rating updates are the MOST IMPORTANT part of the game! If Elo calculations are wrong,
 * the entire competitive ladder becomes meaningless. We test all matchup combinations:
 * - Registered vs Registered (save to MongoDB)
 * - Guest vs Guest (save to memory)
 * - Registered vs Guest (hybrid: DB + memory)
 * - Win/Loss/Draw scenarios
 */

import WebSocketManager from '../../WebSocketManager';
import { clearGuests, seedGuest } from '../helpers/fakeGuestModel';
import { Server as HTTPServer } from 'http';
import { EventEmitter } from 'events';
import User from '../../../models/User';

// ============================================================================
// MOCKING SETUP
// ============================================================================
// We mock external dependencies to test in isolation

jest.mock('../../../models/User');      // Don't hit MongoDB
jest.mock('../../../models/Word');      // Don't hit MongoDB
jest.mock('../../TimerManager');        // Don't use real timers
jest.mock('../../../models/Guest', () => require('../helpers/fakeGuestModel').fakeGuestModule);
jest.mock('../../../models/Game', () => require('../helpers/fakeGameModel').fakeGameModule);

// Mock global state (we control users and games in tests)
jest.mock('../../state', () => ({
  onlineUsers: new Map(),  // userId -> socketId
  games: {}                 // gameId -> game object
}));

// Mock utilities (word generation, country lookup). The Elo maths in ../../elo is
// NOT mocked: rating changes below are real Elo values (K = 32), and the maths
// itself is tested in elo.test.ts.
jest.mock('../../utils', () => ({
  getRandomWord: jest.fn().mockResolvedValue('APPLE'),
  getCountryFromRequest: jest.fn().mockReturnValue(null)
}));

import { onlineUsers, games } from '../../state';
import { ratingOutcomes } from '../../elo';

const mockUser = User as jest.Mocked<typeof User>;

interface MockSocket {
  id: string;
  emit: jest.Mock;
  data: { userId?: string };
}

/** A socket as the handshake leaves it: `data.userId` is the token-verified user. */
function createMockSocket(socketId: string, userId?: string): MockSocket {
  return {
    id: socketId,
    emit: jest.fn(),
    data: userId ? { userId } : {}
  };
}

describe('WebSocketManager - Game End', () => {
  let wsManager: WebSocketManager;
  let mockHttpServer: HTTPServer;

  beforeEach(() => {
    // Clear state
    onlineUsers.clear();
    Object.keys(games).forEach(key => delete games[key]);

    // Reset mocks
    jest.clearAllMocks();

    // Mock User.find with lean() chain
    mockUser.find = jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue([])
    });

    // Create mock HTTP server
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
      (wsManager as any).stopCleanup();
      const io = (wsManager as any).getIoInstance();
      if (io) {
        io.close(() => done());
      } else {
        done();
      }
    } else {
      done();
    }
  });

  describe('checkGameEnd()', () => {
    /**
     * TEST: Game continues when board is not full
     *
     * SCENARIO:
     * - 5x5 grid has many empty cells
     * - Player 1 has 10 points, Player 2 has 8 points
     *
     * EXPECTED BEHAVIOR:
     * - checkGameEnd() does nothing (game continues)
     * - No "game-ended" events emitted
     * - Game object remains in memory
     *
     * WHY: Game only ends when ALL 25 cells are filled
     */
    it('should not end game when board is not full', async () => {
      // ========== ARRANGE (Setup) ==========
      const gameId = 'game-ongoing';
      games[gameId] = {
        player1: { id: 'user-1', userName: 'player1', score: 10, selectedCells: [], words: [], country: null },
        player2: { id: 'user-2', userName: 'player2', score: 8, selectedCells: [], words: [], country: null },
        gameGrid: [
          ['A', '', '', '', ''],      // Row 0: Only 1 filled
          ['', '', '', '', ''],        // Row 1: Empty
          ['H', 'E', 'L', 'L', 'O'],  // Row 2: Starting word (5 filled)
          ['', '', '', '', ''],        // Row 3: Empty
          ['', '', '', '', '']         // Row 4: Empty
        ],
        // Total: Only 6 cells filled out of 25
        turn: 'user-1',
        lastSubmittedWord: '',
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: []
      };

      onlineUsers.set('user-1', 'socket-1');
      onlineUsers.set('user-2', 'socket-2');

      // Mock Socket.io to track events
      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // ========== ACT (Execute) ==========
      await (wsManager as any).checkGameEnd(gameId);

      // ========== ASSERT (Verify) ==========

      // 1. Verify no game-ended events emitted
      const gameEndEvents = emitCalls.filter(c => c.event === 'game-ended');
      expect(gameEndEvents).toHaveLength(0);

      // 2. Verify game still exists (not deleted)
      expect(games[gameId]).toBeDefined();
    });

    /**
     * TEST: Game ends when board is full - Player 1 wins
     *
     * SCENARIO:
     * - All 25 cells filled
     * - Player 1: 25 points (winner)
     * - Player 2: 18 points (loser)
     *
     * EXPECTED BEHAVIOR:
     * 1. Detect board is full
     * 2. Calculate winner (player 1 has higher score)
     * 3. Update ratings via updateUserStats('player1Wins')
     * 4. Clear game timer
     * 5. Delete game from memory
     * 6. Emit "game-ended" to both players with:
     *    - Player 1: result='win', ratingChange=+16
     *    - Player 2: result='lose', ratingChange=-16
     */
    it('should end game when board is full with player1 winning', async () => {
      // ========== ARRANGE (Setup) ==========
      const gameId = 'game-full';
      games[gameId] = {
        player1: { id: 'user-1', userName: 'player1', score: 25, selectedCells: [], words: [], country: null },
        player2: { id: 'user-2', userName: 'player2', score: 18, selectedCells: [], words: [], country: null },
        gameGrid: Array(5).fill(Array(5).fill('X')), // All 25 cells filled
        turn: 'user-1',
        lastSubmittedWord: 'WORD',
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: []
      };

      onlineUsers.set('user-1', 'socket-1');
      onlineUsers.set('user-2', 'socket-2');

      // Mock Socket.io to track events
      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.clearTimer = jest.fn();

      // Mock updateUserStats to avoid actual DB calls
      const updateStatsSpy = jest.spyOn(wsManager as any, 'updateUserStats')
        .mockResolvedValue({ player1Change: 16, player2Change: -16 });

      // ========== ACT (Execute) ==========
      await (wsManager as any).checkGameEnd(gameId);

      // ========== ASSERT (Verify) ==========

      // 1. Verify updateUserStats called with correct outcome
      expect(updateStatsSpy).toHaveBeenCalledWith('user-1', 'user-2', 'player1Wins');

      // 2. Verify timer cleared (no more turns)
      expect(mockTimerManager.clearTimer).toHaveBeenCalledWith(gameId);

      // 3. Verify game deleted from memory (cleanup)
      expect(games[gameId]).toBeUndefined();

      // 4. Verify game-ended emitted to BOTH players
      const gameEndEvents = emitCalls.filter(c => c.event === 'game-ended');
      expect(gameEndEvents).toHaveLength(2);

      // 5. Verify Player 1 receives "win" with +16 rating
      const player1Event = gameEndEvents.find(e => e.socketId === 'socket-1');
      expect(player1Event.data.result).toBe('win');
      expect(player1Event.data.ratingChange).toBe(16);

      // 6. Verify Player 2 receives "lose" with -16 rating
      const player2Event = gameEndEvents.find(e => e.socketId === 'socket-2');
      expect(player2Event.data.result).toBe('lose');
      expect(player2Event.data.ratingChange).toBe(-16);

      updateStatsSpy.mockRestore();
    });

    /**
     * TEST: Game ends when board is full - Player 2 wins
     *
     * SCENARIO:
     * - All 25 cells filled
     * - Player 1: 15 points
     * - Player 2: 22 points (winner)
     *
     * EXPECTED BEHAVIOR:
     * - updateUserStats called with 'player2Wins'
     * - Player 1 receives "lose"
     * - Player 2 receives "win"
     */
    it('should end game when board is full with player2 winning', async () => {
      const gameId = 'game-full-p2';
      games[gameId] = {
        player1: { id: 'user-1', userName: 'player1', score: 15, selectedCells: [], words: [], country: null },
        player2: { id: 'user-2', userName: 'player2', score: 22, selectedCells: [], words: [], country: null },
        gameGrid: Array(5).fill(Array(5).fill('X')), // Full board
        turn: 'user-2',
        lastSubmittedWord: 'WORD',
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: []
      };

      onlineUsers.set('user-1', 'socket-1');
      onlineUsers.set('user-2', 'socket-2');

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      mockUser.findById = jest.fn();
      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.clearTimer = jest.fn();

      const updateStatsSpy = jest.spyOn(wsManager as any, 'updateUserStats')
        .mockResolvedValue({ player1Change: -16, player2Change: 16 });

      // Execute
      await (wsManager as any).checkGameEnd(gameId);

      // Verify
      expect(updateStatsSpy).toHaveBeenCalledWith('user-1', 'user-2', 'player2Wins');

      const gameEndEvents = emitCalls.filter(c => c.event === 'game-ended');
      const player1Event = gameEndEvents.find(e => e.socketId === 'socket-1');
      expect(player1Event.data.result).toBe('lose');

      const player2Event = gameEndEvents.find(e => e.socketId === 'socket-2');
      expect(player2Event.data.result).toBe('win');

      updateStatsSpy.mockRestore();
    });

    /**
     * TEST: Game ends in a draw (tied scores)
     *
     * SCENARIO:
     * - Board full, both players have 20 points
     *
     * EXPECTED BEHAVIOR:
     * - updateUserStats called with 'draw'
     * - Both players receive result='draw' with ratingChange=0
     * - Neither player gains or loses rating
     */
    it('should handle draw when scores are equal', async () => {
      const gameId = 'game-draw';
      games[gameId] = {
        player1: { id: 'user-1', userName: 'player1', score: 20, selectedCells: [], words: [], country: null },
        player2: { id: 'user-2', userName: 'player2', score: 20, selectedCells: [], words: [], country: null },
        gameGrid: Array(5).fill(Array(5).fill('X')),
        turn: 'user-1',
        lastSubmittedWord: '',
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: []
      };

      onlineUsers.set('user-1', 'socket-1');
      onlineUsers.set('user-2', 'socket-2');

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.clearTimer = jest.fn();

      const updateStatsSpy = jest.spyOn(wsManager as any, 'updateUserStats')
        .mockResolvedValue({ player1Change: 0, player2Change: 0 });

      // Execute
      await (wsManager as any).checkGameEnd(gameId);

      // Verify
      expect(updateStatsSpy).toHaveBeenCalledWith('user-1', 'user-2', 'draw');

      const gameEndEvents = emitCalls.filter(c => c.event === 'game-ended');
      expect(gameEndEvents).toHaveLength(2);
      expect(gameEndEvents[0].data.result).toBe('draw');
      expect(gameEndEvents[0].data.ratingChange).toBe(0);

      updateStatsSpy.mockRestore();
    });
  });

  describe('updateUserStats()', () => {
    /**
     * TEST: Registered vs Registered - Player 1 wins
     *
     * SCENARIO:
     * - Both players have MongoDB accounts
     * - Player 1 (1000 rating) defeats Player 2 (1050 rating)
     *
     * EXPECTED BEHAVIOR:
     * 1. Player 1: wins++ (5→6), rating increases (1000→1018: the underdog gains more than 16)
     * 2. Player 2: losses++ (4→5), rating decreases (1050→1032)
     * 3. Both users saved to MongoDB
     * 4. Returns { player1Change: +18, player2Change: -18 }
     *
     * WHY: This is standard competitive mode - stats persist forever in DB
     */
    it('should update stats for two registered users when player1 wins', async () => {
      const player1Id = 'user-123';
      const player2Id = 'user-456';

      const mockPlayer1 = {
        _id: player1Id,
        rating: 1000,
        wins: 5,
        losses: 2,
        draws: 1,
        save: jest.fn().mockResolvedValue(true)
      };

      const mockPlayer2 = {
        _id: player2Id,
        rating: 1050,
        wins: 3,
        losses: 4,
        draws: 0,
        save: jest.fn().mockResolvedValue(true)
      };

      mockUser.findById = jest.fn((id) => {
        if (id === player1Id) return Promise.resolve(mockPlayer1);
        if (id === player2Id) return Promise.resolve(mockPlayer2);
        return Promise.resolve(null);
      }) as any;

      // Execute
      const result = await (wsManager as any).updateUserStats(player1Id, player2Id, 'player1Wins');

      // Verify stats updated
      expect(mockPlayer1.wins).toBe(6);
      expect(mockPlayer1.rating).toBe(1018);
      expect(mockPlayer2.losses).toBe(5);
      expect(mockPlayer2.rating).toBe(1032);

      // Verify saved
      expect(mockPlayer1.save).toHaveBeenCalled();
      expect(mockPlayer2.save).toHaveBeenCalled();

      // Verify return value
      expect(result).toEqual({
        player1Change: 18,
        player2Change: -18
      });
    });

    /**
     * TEST: Registered vs Registered - Player 2 wins
     *
     * SCENARIO:
     * - Both new accounts (both at 1000 rating)
     * - Player 2 wins
     *
     * EXPECTED BEHAVIOR:
     * - Player 1: losses++ (0→1), rating decreases (1000→984)
     * - Player 2: wins++ (0→1), rating increases (1000→1016)
     */
    it('should update stats for two registered users when player2 wins', async () => {
      const player1Id = 'user-1';
      const player2Id = 'user-2';

      const mockPlayer1 = {
        _id: player1Id,
        rating: 1000,
        wins: 0,
        losses: 0,
        draws: 0,
        save: jest.fn().mockResolvedValue(true)
      };

      const mockPlayer2 = {
        _id: player2Id,
        rating: 1000,
        wins: 0,
        losses: 0,
        draws: 0,
        save: jest.fn().mockResolvedValue(true)
      };

      mockUser.findById = jest.fn((id) => {
        if (id === player1Id) return Promise.resolve(mockPlayer1);
        if (id === player2Id) return Promise.resolve(mockPlayer2);
        return Promise.resolve(null);
      }) as any;

      // Execute
      await (wsManager as any).updateUserStats(player1Id, player2Id, 'player2Wins');

      // Verify
      expect(mockPlayer1.losses).toBe(1);
      expect(mockPlayer1.rating).toBe(984);
      expect(mockPlayer2.wins).toBe(1);
      expect(mockPlayer2.rating).toBe(1016);
    });

    /**
     * TEST: Registered vs Registered - Draw
     *
     * SCENARIO:
     * - Both registered users tie
     *
     * EXPECTED BEHAVIOR:
     * - Both: draws++ (0→1)
     * - Equal ratings, so no rating change (returns 0 for both)
     */
    it('should update stats for registered users on draw', async () => {
      const player1Id = 'user-1';
      const player2Id = 'user-2';

      const mockPlayer1 = {
        _id: player1Id,
        rating: 1000,
        wins: 0,
        losses: 0,
        draws: 0,
        save: jest.fn().mockResolvedValue(true)
      };

      const mockPlayer2 = {
        _id: player2Id,
        rating: 1000,
        wins: 0,
        losses: 0,
        draws: 0,
        save: jest.fn().mockResolvedValue(true)
      };

      mockUser.findById = jest.fn((id) => {
        if (id === player1Id) return Promise.resolve(mockPlayer1);
        if (id === player2Id) return Promise.resolve(mockPlayer2);
        return Promise.resolve(null);
      }) as any;

      // Execute
      const result = await (wsManager as any).updateUserStats(player1Id, player2Id, 'draw');

      // Verify draws incremented, no rating change
      expect(mockPlayer1.draws).toBe(1);
      expect(mockPlayer2.draws).toBe(1);
      expect(result.player1Change).toBe(0);
      expect(result.player2Change).toBe(0);
    });

    /**
     * TEST: Guest vs Guest - Player 1 wins
     *
     * SCENARIO:
     * - Two guests (no MongoDB accounts)
     * - Both start at 1000 rating
     * - Guest 1 wins
     *
     * EXPECTED BEHAVIOR:
     * 1. Guest 1: rating 1000→1016, wins 0→1 (stored in MEMORY)
     * 2. Guest 2: rating 1000→984, losses 0→1 (stored in MEMORY)
     * 3. NO database calls (guests don't have accounts)
     * 4. Returns { player1Change: +16, player2Change: -16 }
     *
     * WHY: Guests can play competitively, but their stats only exist
     * in backend memory (lost on server restart or browser refresh)
     */
    it('should update guest stats in memory for two guests when player1 wins', async () => {
      const guest1Id = 'guest-abc';
      const guest2Id = 'guest-xyz';

      // Set initial guest ratings
      const guestManager = (wsManager as any).guestManager;
      seedGuest(guest1Id, { rating: 1000 });
      seedGuest(guest2Id, { rating: 1000 });

      // Execute
      const result = await (wsManager as any).updateUserStats(guest1Id, guest2Id, 'player1Wins');

      // Verify ratings updated
      expect(wsManager.getGuestRating(guest1Id)).toBe(1016);
      expect(wsManager.getGuestRating(guest2Id)).toBe(984);

      // Verify W/L/D updated
      const guest1Stats = wsManager.getGuestStats(guest1Id);
      expect(guest1Stats.wins).toBe(1);
      expect(guest1Stats.losses).toBe(0);

      const guest2Stats = wsManager.getGuestStats(guest2Id);
      expect(guest2Stats.wins).toBe(0);
      expect(guest2Stats.losses).toBe(1);

      // Verify return value
      expect(result).toEqual({
        player1Change: 16,
        player2Change: -16
      });
    });

    /**
     * TEST: Guest vs Guest - Player 2 wins
     *
     * SCENARIO:
     * - Guest 2 defeats Guest 1
     *
     * EXPECTED BEHAVIOR:
     * - Guest 1: rating 984, losses 1 (in memory)
     * - Guest 2: rating 1016, wins 1 (in memory)
     */
    it('should update guest stats for two guests when player2 wins', async () => {
      const guest1Id = 'guest-1';
      const guest2Id = 'guest-2';

      const guestManager = (wsManager as any).guestManager;
      seedGuest(guest1Id, { rating: 1000 });
      seedGuest(guest2Id, { rating: 1000 });

      // Execute
      await (wsManager as any).updateUserStats(guest1Id, guest2Id, 'player2Wins');

      // Verify
      expect(wsManager.getGuestRating(guest1Id)).toBe(984);
      expect(wsManager.getGuestRating(guest2Id)).toBe(1016);

      const guest1Stats = wsManager.getGuestStats(guest1Id);
      expect(guest1Stats.losses).toBe(1);

      const guest2Stats = wsManager.getGuestStats(guest2Id);
      expect(guest2Stats.wins).toBe(1);
    });

    /**
     * TEST: Guest vs Guest - Draw
     *
     * SCENARIO:
     * - Two guests tie
     *
     * EXPECTED BEHAVIOR:
     * - Both: draws++ (0→1), no rating change (equal ratings)
     * - Stored in memory only
     */
    it('should update guest stats for two guests on draw', async () => {
      const guest1Id = 'guest-1';
      const guest2Id = 'guest-2';

      const guestManager = (wsManager as any).guestManager;
      seedGuest(guest1Id, { rating: 1000 });
      seedGuest(guest2Id, { rating: 1000 });

      // Execute
      const result = await (wsManager as any).updateUserStats(guest1Id, guest2Id, 'draw');

      // Verify no rating change
      expect(result.player1Change).toBe(0);
      expect(result.player2Change).toBe(0);

      // Verify draws incremented
      const guest1Stats = wsManager.getGuestStats(guest1Id);
      expect(guest1Stats.draws).toBe(1);

      const guest2Stats = wsManager.getGuestStats(guest2Id);
      expect(guest2Stats.draws).toBe(1);
    });

    /**
     * TEST: Guest vs Registered - Guest wins (CRITICAL HYBRID TEST)
     *
     * SCENARIO:
     * - Guest (1000 rating) vs Registered user (1050 rating)
     * - Guest wins
     *
     * EXPECTED BEHAVIOR:
     * 1. Guest: rating 1000→1018, wins 0→1 (MEMORY)
     * 2. Registered: rating 1050→1032, losses 2→3 (DATABASE)
     * 3. Hybrid storage: DB for registered, memory for guest
     *
     * WHY THIS IS CRITICAL:
     * This tests the most complex scenario - one player's stats go to DB,
     * the other's stats stay in memory. Must handle both correctly!
     */
    it('should handle guest vs registered user (guest wins)', async () => {
      const guestId = 'guest-123';
      const registeredId = 'user-456';

      const guestManager = (wsManager as any).guestManager;
      seedGuest(guestId, { rating: 1000 });

      const mockRegistered = {
        _id: registeredId,
        rating: 1050,
        wins: 5,
        losses: 2,
        draws: 0,
        save: jest.fn().mockResolvedValue(true)
      };

      mockUser.findById = jest.fn().mockResolvedValue(mockRegistered) as any;

      // Execute - guest wins
      const result = await (wsManager as any).updateUserStats(guestId, registeredId, 'player1Wins');

      // Verify guest rating updated in memory
      expect(wsManager.getGuestRating(guestId)).toBe(1018);
      expect(wsManager.getGuestStats(guestId).wins).toBe(1);

      // Verify registered user stats updated in DB
      expect(mockRegistered.losses).toBe(3);
      expect(mockRegistered.rating).toBe(1032);
      expect(mockRegistered.save).toHaveBeenCalled();

      expect(result).toEqual({
        player1Change: 18,
        player2Change: -18
      });
    });

    /**
     * TEST: Registered vs Guest - Registered wins (CRITICAL HYBRID TEST)
     *
     * SCENARIO:
     * - Registered user defeats Guest
     *
     * EXPECTED BEHAVIOR:
     * - Registered: wins++ (0→1), rating 1000→1016 (DATABASE)
     * - Guest: losses++ (0→1), rating 1000→984 (MEMORY)
     *
     * WHY: Same hybrid logic, but winner is the registered user
     */
    it('should handle registered vs guest (registered wins)', async () => {
      const registeredId = 'user-123';
      const guestId = 'guest-456';

      const guestManager = (wsManager as any).guestManager;
      seedGuest(guestId, { rating: 1000 });

      const mockRegistered = {
        _id: registeredId,
        rating: 1000,
        wins: 0,
        losses: 0,
        draws: 0,
        save: jest.fn().mockResolvedValue(true)
      };

      mockUser.findById = jest.fn().mockResolvedValue(mockRegistered) as any;

      // Execute - registered wins (player1Wins but player2 is guest)
      await (wsManager as any).updateUserStats(registeredId, guestId, 'player1Wins');

      // Verify
      expect(mockRegistered.wins).toBe(1);
      expect(mockRegistered.rating).toBe(1016);

      expect(wsManager.getGuestRating(guestId)).toBe(984);
      expect(wsManager.getGuestStats(guestId).losses).toBe(1);
    });

    /**
     * TEST: Error handling - User not found in database
     *
     * SCENARIO:
     * - Attempting to update stats for registered user
     * - User.findById() returns null (deleted account?)
     *
     * EXPECTED BEHAVIOR:
     * - Error logged
     * - Returns null (game end proceeds without stat update)
     */
    it('should return null when user not found', async () => {
      mockUser.findById = jest.fn().mockResolvedValue(null) as any;

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      // Execute
      const result = await (wsManager as any).updateUserStats('user-1', 'user-2', 'player1Wins');

      // Verify
      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });

    /**
     * TEST: Error handling - Database save failure
     *
     * SCENARIO:
     * - Player 1's stats updated correctly
     * - Player 1's save() throws error (MongoDB connection issue)
     *
     * EXPECTED BEHAVIOR:
     * - Error logged
     * - Returns null (graceful failure)
     * - Game doesn't crash
     */
    it('should handle database save error', async () => {
      const mockPlayer1 = {
        _id: 'user-1',
        rating: 1000,
        wins: 0,
        losses: 0,
        draws: 0,
        save: jest.fn().mockRejectedValue(new Error('DB error'))
      };

      const mockPlayer2 = {
        _id: 'user-2',
        rating: 1000,
        wins: 0,
        losses: 0,
        draws: 0,
        save: jest.fn().mockResolvedValue(true)
      };

      mockUser.findById = jest.fn((id) => {
        if (id === 'user-1') return Promise.resolve(mockPlayer1);
        if (id === 'user-2') return Promise.resolve(mockPlayer2);
        return Promise.resolve(null);
      }) as any;

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      // Execute
      const result = await (wsManager as any).updateUserStats('user-1', 'user-2', 'player1Wins');

      // Verify error handled
      expect(consoleErrorSpy).toHaveBeenCalled();
      expect(result).toBeNull();

      consoleErrorSpy.mockRestore();
    });

    /**
     * Draws between UNEQUAL ratings move ratings like normal Elo: the lower-rated
     * player gains, the higher-rated one loses the same amount. 1000 vs 1200:
     * expected score 0.24 vs 0.76, so 32 × (0.5 − 0.24) ≈ +8 / −8.
     * One test per storage path: registered, guests, and mixed.
     */
    describe('draw between unequal ratings', () => {
      const registered = (id: string, rating: number) => ({
        _id: id, rating, wins: 0, losses: 0, draws: 0, save: jest.fn().mockResolvedValue(true)
      });

      it('two registered users: lower gains, higher loses, both saved', async () => {
        const low = registered('user-low', 1000);
        const high = registered('user-high', 1200);
        mockUser.findById = jest.fn((id) => Promise.resolve(id === low._id ? low : high)) as any;

        const result = await (wsManager as any).updateUserStats(low._id, high._id, 'draw');

        expect(result).toEqual({ player1Change: 8, player2Change: -8 });
        expect(low).toMatchObject({ rating: 1008, draws: 1, wins: 0, losses: 0 });
        expect(high).toMatchObject({ rating: 1192, draws: 1, wins: 0, losses: 0 });
        expect(low.save).toHaveBeenCalled();
        expect(high.save).toHaveBeenCalled();
      });

      it('two guests: ratings change in memory', async () => {
        const guestManager = (wsManager as any).guestManager;
        seedGuest('guest-high', { rating: 1200 });
        seedGuest('guest-low', { rating: 1000 });

        const result = await (wsManager as any).updateUserStats('guest-high', 'guest-low', 'draw');

        expect(result).toEqual({ player1Change: -8, player2Change: 8 });
        expect(wsManager.getGuestStats('guest-high')).toEqual({ rating: 1192, wins: 0, losses: 0, draws: 1 });
        expect(wsManager.getGuestStats('guest-low')).toEqual({ rating: 1008, wins: 0, losses: 0, draws: 1 });
      });

      it('guest vs registered: both sides change', async () => {
        const guestManager = (wsManager as any).guestManager;
        seedGuest('guest-low', { rating: 1000 });
        const high = registered('user-high', 1200);
        mockUser.findById = jest.fn().mockResolvedValue(high) as any;

        const result = await (wsManager as any).updateUserStats('guest-low', high._id, 'draw');

        expect(result).toEqual({ player1Change: 8, player2Change: -8 });
        expect(wsManager.getGuestStats('guest-low')).toMatchObject({ rating: 1008, draws: 1 });
        expect(high).toMatchObject({ rating: 1192, draws: 1 });
      });

      it('the real change equals the pre-game preview', async () => {
        const preview = { low: ratingOutcomes(1000, 1200).draw, high: ratingOutcomes(1200, 1000).draw };
        const low = registered('user-low', 1000);
        const high = registered('user-high', 1200);
        mockUser.findById = jest.fn((id) => Promise.resolve(id === low._id ? low : high)) as any;

        const result = await (wsManager as any).updateUserStats(low._id, high._id, 'draw');

        expect(result).toEqual({ player1Change: preview.low, player2Change: preview.high });
      });
    });
  });

  describe('handleQuitGame()', () => {
    /**
     * TEST: Player 1 quits - Opponent wins by forfeit
     *
     * SCENARIO:
     * - Game in progress (board not full)
     * - Player 1 clicks "Quit Game"
     *
     * EXPECTED BEHAVIOR:
     * 1. Player 2 awarded automatic win (updateUserStats with 'player2Wins')
     * 2. Timer cleared (game over)
     * 3. Game deleted from memory
     * 4. Events emitted:
     *    - Player 1: result='lose', reason='You quit the game'
     *    - Player 2: result='win', reason='Opponent quit the game'
     * 5. Ratings updated (Player 1 loses rating, Player 2 gains rating)
     *
     * WHY: Quitting counts as a loss to discourage rage-quitting
     */
    it('should award win to opponent when player1 quits', async () => {
      const gameId = 'game-quit';
      games[gameId] = {
        player1: { id: 'user-1', userName: 'player1', score: 10, selectedCells: [], words: [], country: null },
        player2: { id: 'user-2', userName: 'player2', score: 8, selectedCells: [], words: [], country: null },
        gameGrid: Array(5).fill(Array(5).fill('')),
        turn: 'user-1',
        lastSubmittedWord: '',
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: []
      };

      onlineUsers.set('user-1', 'socket-1');
      onlineUsers.set('user-2', 'socket-2');

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.clearTimer = jest.fn();

      const updateStatsSpy = jest.spyOn(wsManager as any, 'updateUserStats')
        .mockResolvedValue({ player1Change: -16, player2Change: 16 });

      // Execute - player1 quits
      await (wsManager as any).handleQuitGame(createMockSocket('socket-1', 'user-1'), { gameId, playerId: 'user-1' });

      // Verify updateUserStats called with player2Wins
      expect(updateStatsSpy).toHaveBeenCalledWith('user-1', 'user-2', 'player2Wins');

      // Verify timer cleared
      expect(mockTimerManager.clearTimer).toHaveBeenCalledWith(gameId);

      // Verify game deleted
      expect(games[gameId]).toBeUndefined();

      // Verify game-ended emitted
      const gameEndEvents = emitCalls.filter(c => c.event === 'game-ended');
      expect(gameEndEvents).toHaveLength(2);

      const player1Event = gameEndEvents.find(e => e.socketId === 'socket-1');
      expect(player1Event.data.result).toBe('lose');
      expect(player1Event.data.reason).toContain('You quit');

      const player2Event = gameEndEvents.find(e => e.socketId === 'socket-2');
      expect(player2Event.data.result).toBe('win');
      expect(player2Event.data.reason).toContain('Opponent quit');

      updateStatsSpy.mockRestore();
    });

    /**
     * TEST: Player 2 quits - Opponent wins by forfeit
     *
     * SCENARIO:
     * - Player 2 quits mid-game
     *
     * EXPECTED BEHAVIOR:
     * - Player 1 awarded automatic win (updateUserStats with 'player1Wins')
     * - Player 1 receives "win", Player 2 receives "lose"
     */
    it('should award win to opponent when player2 quits', async () => {
      const gameId = 'game-quit-p2';
      games[gameId] = {
        player1: { id: 'user-1', userName: 'player1', score: 10, selectedCells: [], words: [], country: null },
        player2: { id: 'user-2', userName: 'player2', score: 12, selectedCells: [], words: [], country: null },
        gameGrid: Array(5).fill(Array(5).fill('')),
        turn: 'user-2',
        lastSubmittedWord: '',
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: []
      };

      onlineUsers.set('user-1', 'socket-1');
      onlineUsers.set('user-2', 'socket-2');

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.clearTimer = jest.fn();

      const updateStatsSpy = jest.spyOn(wsManager as any, 'updateUserStats')
        .mockResolvedValue({ player1Change: 16, player2Change: -16 });

      // Execute - player2 quits
      await (wsManager as any).handleQuitGame(createMockSocket('socket-2', 'user-2'), { gameId, playerId: 'user-2' });

      // Verify player1 wins
      expect(updateStatsSpy).toHaveBeenCalledWith('user-1', 'user-2', 'player1Wins');

      const gameEndEvents = emitCalls.filter(c => c.event === 'game-ended');

      const player1Event = gameEndEvents.find(e => e.socketId === 'socket-1');
      expect(player1Event.data.result).toBe('win');

      const player2Event = gameEndEvents.find(e => e.socketId === 'socket-2');
      expect(player2Event.data.result).toBe('lose');

      updateStatsSpy.mockRestore();
    });

    /**
     * TEST: Error handling - Game not found
     *
     * SCENARIO:
     * - Player tries to quit non-existent game
     *
     * EXPECTED BEHAVIOR:
     * - No forfeit, no rating change
     * - No crash
     */
    it('should handle game not found gracefully', async () => {
      const endSpy = jest.spyOn(wsManager as any, 'endGameByForfeit');

      // Execute with invalid gameId
      await expect(
        (wsManager as any).handleQuitGame(createMockSocket('socket-1', 'user-1'), { gameId: 'invalid', playerId: 'user-1' })
      ).resolves.toBeUndefined();

      // No game, no forfeit
      expect(endSpy).not.toHaveBeenCalled();
    });
  });
});
