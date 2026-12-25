/**
 * WebSocketManager Game Flow Tests
 *
 * PURPOSE:
 * These tests verify the core gameplay loop - when players mark themselves ready,
 * when a game starts, and how word submissions work (validation, scoring, turn switching).
 *
 * WHAT WE'RE TESTING:
 * - handlePlayerReady() - Players mark ready in pre-game lobby → game starts
 * - handleSubmitWord() - Player submits a word → validation → score → switch turns
 *
 * WHY THESE TESTS MATTER:
 * This is the heart of the game! If word validation breaks or turns don't switch,
 * the game is unplayable. We test all edge cases:
 * - Invalid words (not in dictionary)
 * - Already used words
 * - Submitting when it's not your turn
 * - Database errors
 */

import WebSocketManager, { MISSED_TURN_PLACEHOLDER, MAX_MISSED_TURNS } from '../../WebSocketManager';
import { Server as HTTPServer } from 'http';
import { EventEmitter } from 'events';
import User from '../../../models/User';
import Word from '../../../models/Word';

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

import { onlineUsers, games } from '../../state';

const mockUser = User as jest.Mocked<typeof User>;
const mockWord = Word as jest.Mocked<typeof Word>;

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

describe('WebSocketManager - Game Flow', () => {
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

  describe('handlePlayerReady()', () => {
    beforeEach(() => {
      // Setup a game in pre-game state
      const gameId = 'game-test';
      games[gameId] = {
        player1: {
          id: 'user-1',
          userName: 'player1',
          score: 0,
          selectedCells: [],
          words: [],
          isReady: false,
          country: null
        },
        player2: {
          id: 'user-2',
          userName: 'player2',
          score: 0,
          selectedCells: [],
          words: [],
          isReady: false,
          country: null
        },
        gameGrid: [
          ['', '', '', '', ''],
          ['', '', '', '', ''],
          ['H', 'E', 'L', 'L', 'O'],
          ['', '', '', '', ''],
          ['', '', '', '', '']
        ],
        turn: 'user-1',
        lastSubmittedWord: '',
        lastSubmittedCells: [],
        lastNewLetterCell: null,
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: [],
        wordDefinitions: {}
      };

      onlineUsers.set('user-1', 'socket-1');
      onlineUsers.set('user-2', 'socket-2');
    });

    /**
     * TEST: First player marks ready (game doesn't start yet)
     *
     * SCENARIO:
     * - Two players in pre-game lobby
     * - Player 1 clicks "Ready"
     * - Player 2 hasn't clicked ready yet
     *
     * EXPECTED BEHAVIOR:
     * - Player 1's isReady flag set to true
     * - Player 2 receives "opponent-ready" notification
     * - Game does NOT start (need both players ready)
     */
    it('should mark first player as ready and emit opponent-ready', () => {
      // ========== ARRANGE (Setup) ==========
      const mockSocket = createMockSocket('socket-1', 'user-1');
      const gameId = 'game-test';

      // Mock Socket.io to track what events are emitted
      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // ========== ACT (Execute) ==========
      (wsManager as any).handlePlayerReady(mockSocket, { gameId, playerId: 'user-1' });

      // ========== ASSERT (Verify) ==========

      // 1. Verify player1 marked as ready, player2 still not ready
      expect(games[gameId].player1.isReady).toBe(true);
      expect(games[gameId].player2.isReady).toBe(false);

      // 2. Verify opponent-ready event sent to player2 only
      const opponentReadyEvents = emitCalls.filter(c => c.event === 'opponent-ready');
      expect(opponentReadyEvents).toHaveLength(1);
      expect(opponentReadyEvents[0].socketId).toBe('socket-2');

      // 3. Verify game-start NOT emitted (both players need to be ready)
      const gameStartEvents = emitCalls.filter(c => c.event === 'game-start');
      expect(gameStartEvents).toHaveLength(0);
    });

    /**
     * TEST: Game starts when both players mark ready
     *
     * SCENARIO:
     * - Two players in pre-game lobby
     * - Player 1 clicks "Ready"
     * - Player 2 clicks "Ready"
     *
     * EXPECTED BEHAVIOR:
     * 1. Both players marked as ready
     * 2. "game-start" event sent to both players
     * 3. 90-second turn timer starts
     * 4. Both players receive "timer-start" event
     * 5. Online users list updated (they're now in-game, removed from lobby)
     */
    it('should start game when both players are ready', () => {
      // ========== ARRANGE (Setup) ==========
      const mockSocket1 = createMockSocket('socket-1', 'user-1');
      const mockSocket2 = createMockSocket('socket-2', 'user-2');
      const gameId = 'game-test';

      // Mock Socket.io to track events
      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // Mock timer to verify it gets started
      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.startTimer = jest.fn();

      // Spy on broadcastOnlineUsers to verify it's called
      const broadcastSpy = jest.spyOn(wsManager as any, 'broadcastOnlineUsers');

      // ========== ACT (Execute) ==========

      // Player 1 marks ready
      (wsManager as any).handlePlayerReady(mockSocket1, { gameId, playerId: 'user-1' });

      // Player 2 marks ready (this should trigger game start)
      (wsManager as any).handlePlayerReady(mockSocket2, { gameId, playerId: 'user-2' });

      // ========== ASSERT (Verify) ==========

      // 1. Verify both players marked as ready
      expect(games[gameId].player1.isReady).toBe(true);
      expect(games[gameId].player2.isReady).toBe(true);

      // 2. Verify game-start event sent to BOTH players
      const gameStartEvents = emitCalls.filter(c => c.event === 'game-start');
      expect(gameStartEvents).toHaveLength(2);
      expect(gameStartEvents.some(e => e.socketId === 'socket-1')).toBe(true);
      expect(gameStartEvents.some(e => e.socketId === 'socket-2')).toBe(true);

      // 3. Verify 90-second timer started with correct callback
      expect(mockTimerManager.startTimer).toHaveBeenCalledWith(
        gameId,
        90000,  // 90 seconds
        expect.any(Function)  // Callback for when timer expires
      );

      // 4. Verify timer-start event sent to both players with duration
      const timerStartEvents = emitCalls.filter(c => c.event === 'timer-start');
      expect(timerStartEvents).toHaveLength(2);
      expect(timerStartEvents[0].data.duration).toBe(90000);

      // 5. Verify online users list updated (removes them from lobby)
      expect(broadcastSpy).toHaveBeenCalled();
    });

    /**
     * TEST: Graceful handling of invalid game ID
     *
     * SCENARIO:
     * - Player tries to mark ready with invalid/non-existent game ID
     *
     * EXPECTED BEHAVIOR:
     * - Error logged to console (doesn't crash)
     * - No events emitted
     */
    it('should handle game not found gracefully', () => {
      // ========== ARRANGE (Setup) ==========
      const mockSocket = createMockSocket('socket-1', 'user-1');
      const mockIo = (wsManager as any).getIoInstance();
      const toSpy = jest.spyOn(mockIo, 'to');

      // ========== ACT (Execute with invalid gameId) ==========
      expect(() =>
        (wsManager as any).handlePlayerReady(mockSocket, { gameId: 'invalid', playerId: 'user-1' })
      ).not.toThrow();

      // ========== ASSERT (Verify) ==========
      expect(toSpy).not.toHaveBeenCalled();
      expect(mockSocket.emit).not.toHaveBeenCalled();
    });

    /**
     * TEST: Graceful handling of corrupted game data
     *
     * SCENARIO:
     * - Game exists in memory but missing player information (corrupted state)
     *
     * EXPECTED BEHAVIOR:
     * - Error logged to console (doesn't crash)
     * - No game started
     */
    it('should handle missing player information', () => {
      // ========== ARRANGE (Setup corrupted game) ==========
      const gameId = 'game-no-players';
      // Game object missing player1 and player2 fields (corrupted state)
      games[gameId] = {
        gameGrid: [],
        turn: 'user-1',
        lastSubmittedWord: '',
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: []
      };

      const mockSocket = createMockSocket('socket-1', 'user-1');
      const mockIo = (wsManager as any).getIoInstance();
      const toSpy = jest.spyOn(mockIo, 'to');

      // ========== ACT (Execute) ==========
      expect(() => (wsManager as any).handlePlayerReady(mockSocket, { gameId, playerId: 'user-1' })).not.toThrow();

      // ========== ASSERT (Verify) ==========
      // Nobody can be a player of a game without players: nothing happens.
      expect(toSpy).not.toHaveBeenCalled();
      expect(games[gameId].player1).toBeUndefined();
    });
  });

  describe('handleSubmitWord()', () => {
    // Legal moves on the board below (HELLO across the middle row). The server
    // checks every move against its own grid, so these must really fit it.
    // LOW: W placed under the O, traced L-O-W.
    const LOW = {
      word: 'LOW',
      selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }, { row: 3, column: 4 }],
      newLetterCell: { row: 3, column: 4 }
    };
    // HELLOS: S placed under the O, traced along the whole middle row (6 letters).
    const HELLOS = {
      word: 'HELLOS',
      selectedCells: [
        { row: 2, column: 0 }, { row: 2, column: 1 }, { row: 2, column: 2 },
        { row: 2, column: 3 }, { row: 2, column: 4 }, { row: 3, column: 4 }
      ],
      newLetterCell: { row: 3, column: 4 }
    };

    beforeEach(() => {
      // Setup active game
      const gameId = 'game-active';
      games[gameId] = {
        player1: {
          id: 'user-1',
          userName: 'player1',
          score: 0,
          selectedCells: [],
          words: [],
          country: null
        },
        player2: {
          id: 'user-2',
          userName: 'player2',
          score: 0,
          selectedCells: [],
          words: [],
          country: null
        },
        gameGrid: [
          ['', '', '', '', ''],
          ['', '', '', '', ''],
          ['H', 'E', 'L', 'L', 'O'],
          ['', '', '', '', ''],
          ['', '', '', '', '']
        ],
        turn: 'user-1',
        lastSubmittedWord: '',
        lastSubmittedCells: [],
        lastNewLetterCell: null,
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: [],
        wordDefinitions: {}
      };

      onlineUsers.set('user-1', 'socket-1');
      onlineUsers.set('user-2', 'socket-2');

      // Mock Word.findOne to accept valid words
      mockWord.findOne = jest.fn().mockImplementation(({ word }) => {
        const validWords = ['low', 'hellos', 'hello'];
        return validWords.includes(word)
          ? Promise.resolve({ word })
          : Promise.resolve(null);
      });
    });

    /**
     * TEST: Valid word submission works correctly
     *
     * SCENARIO:
     * - Game is active, it's player 1's turn
     * - Player 1 places W under the O and submits "LOW" (3 letters, valid word)
     *
     * EXPECTED BEHAVIOR:
     * 1. Word is validated (exists in DB, not already used, not the starting word)
     * 2. Player 1's score increases by 3 (word length)
     * 3. Word is added to player 1's words array
     * 4. Turn switches to player 2
     * 5. Timer resets to 90 seconds
     * 6. Both players receive updated game state
     * 7. checkGameEnd is called (to see if board is full)
     */
    it('should process valid word submission and switch turns', async () => {
      // ========== ARRANGE (Setup) ==========
      const gameId = 'game-active';
      const mockSocket = createMockSocket('socket-1', 'user-1');  // Player 1's socket

      // Mock Socket.io emissions to track what events are sent
      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // Mock timer manager to verify timer is reset
      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.resetTimer = jest.fn();

      // Spy on checkGameEnd to verify it's called
      const checkGameEndSpy = jest.spyOn(wsManager as any, 'checkGameEnd').mockResolvedValue(undefined);

      // ========== ACT (Execute the code we're testing) ==========
      await (wsManager as any).handleSubmitWord(mockSocket, { gameId, ...LOW });

      // ========== ASSERT (Verify the results) ==========

      // 1. Verify score increased by word length (3)
      expect(games[gameId].player1.score).toBe(3);

      // 2. Verify word was added to player's words list
      expect(games[gameId].player1.words).toContain('LOW');

      // 3. Verify lastSubmittedWord was updated, and the new letter is on the board
      expect(games[gameId].lastSubmittedWord).toBe('LOW');
      expect(games[gameId].gameGrid[3][4]).toBe('W');

      // 4. Verify turn switched to player 2
      expect(games[gameId].turn).toBe('user-2');

      // 5. Verify timer was reset to 90 seconds
      expect(mockTimerManager.resetTimer).toHaveBeenCalledWith(
        gameId,
        90000,  // 90 seconds in milliseconds
        expect.any(Function)  // Callback function
      );

      // 6. Verify checkGameEnd was called (to check if board is full)
      expect(checkGameEndSpy).toHaveBeenCalledWith(gameId);

      // 7. Verify both players received updated game state
      const stateUpdates = emitCalls.filter(c => c.event === 'game-state-update');
      expect(stateUpdates).toHaveLength(2);  // One for each player

      // 8. Verify timer-start event was sent to both players
      const timerStarts = emitCalls.filter(c => c.event === 'timer-start');
      expect(timerStarts).toHaveLength(2);
      expect(timerStarts[0].data.duration).toBe(90000);

      // Cleanup spy
      checkGameEndSpy.mockRestore();
    });

    /**
     * TEST: Word validation - dictionary check
     *
     * SCENARIO:
     * - Player makes a legal move, but the word isn't in the dictionary
     *
     * EXPECTED BEHAVIOR:
     * - Word lookup in database returns null (not found)
     * - "submit-word-failure" event sent to player with reason "Word not found"
     * - Game state remains unchanged (score, turn)
     */
    it('should reject word not in dictionary', async () => {
      // ========== ARRANGE (Setup) ==========
      const gameId = 'game-active';
      const mockSocket = createMockSocket('socket-1', 'user-1');

      // Mock Word.findOne to return null (word not in dictionary)
      mockWord.findOne = jest.fn().mockResolvedValue(null);

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      mockSocket.emit = jest.fn();

      // ========== ACT (Execute - submit invalid word) ==========
      // A legal move whose word the (mocked) dictionary doesn't know
      await (wsManager as any).handleSubmitWord(mockSocket, { gameId, ...LOW });

      // ========== ASSERT (Verify) ==========

      // 1. Verify failure message sent to player
      expect(mockSocket.emit).toHaveBeenCalledWith('submit-word-failure', 'Word not found');

      // 2. Verify game state unchanged
      expect(games[gameId].player1.score).toBe(0);      // Score unchanged
      expect(games[gameId].turn).toBe('user-1');         // Turn NOT switched
      expect(games[gameId].gameGrid[3][4]).toBe('');     // Letter NOT placed
    });

    /**
     * TEST: Word validation - already used check
     *
     * SCENARIO:
     * - Player tries to submit "LOW"
     * - Opponent already used "LOW" in a previous turn
     *
     * EXPECTED BEHAVIOR:
     * - Validation fails with "Word already used"
     * - Turn doesn't switch
     */
    it('should reject already used word', async () => {
      // ========== ARRANGE (Setup) ==========
      const gameId = 'game-active';
      const mockSocket = createMockSocket('socket-1', 'user-1');

      // Player 2 already used "LOW" in previous turn
      games[gameId].player2.words.push('LOW');

      mockSocket.emit = jest.fn();

      // ========== ACT (Execute - try to reuse word) ==========
      await (wsManager as any).handleSubmitWord(mockSocket, { gameId, ...LOW });

      // ========== ASSERT (Verify) ==========

      // 1. Verify failure message sent
      expect(mockSocket.emit).toHaveBeenCalledWith('submit-word-failure', 'Word already used');

      // 2. Verify turn NOT switched (player gets to try again)
      expect(games[gameId].turn).toBe('user-1');
    });

    /**
     * TEST: Word validation - starting word check
     *
     * SCENARIO:
     * - The game's starting word is "LOW" (set for this test, so a legal move
     *   can spell it; normally the starting word fills the middle row)
     * - Player places W and submits "LOW"
     *
     * EXPECTED BEHAVIOR:
     * - Validation fails with "Can't use starting word"
     * - Turn doesn't switch
     *
     * WHY: The starting word is already on the board and shouldn't be reused
     */
    it('should reject starting word', async () => {
      // ========== ARRANGE (Setup) ==========
      const gameId = 'game-active';
      const mockSocket = createMockSocket('socket-1', 'user-1');

      mockSocket.emit = jest.fn();
      games[gameId].startingWord = 'LOW';

      // ========== ACT (Execute - try to submit starting word) ==========
      await (wsManager as any).handleSubmitWord(mockSocket, { gameId, ...LOW });

      // ========== ASSERT (Verify) ==========

      // 1. Verify failure message sent
      expect(mockSocket.emit).toHaveBeenCalledWith('submit-word-failure', "Can't use starting word");

      // 2. Verify turn NOT switched
      expect(games[gameId].turn).toBe('user-1');
    });

    /**
     * TEST: Turn validation - wrong player submitting
     *
     * SCENARIO:
     * - It's player 1's turn
     * - Player 2 tries to submit a word
     *
     * EXPECTED BEHAVIOR:
     * - Error logged (attempted out-of-turn submission)
     * - Game state resent to player 2 (to resync their client)
     * - Turn remains with player 1
     *
     * WHY: This prevents cheating/race conditions. Even if client is out of sync,
     * backend enforces turn order.
     */
    it('should reject submission when not player\'s turn', async () => {
      // ========== ARRANGE (Setup) ==========
      const gameId = 'game-active';
      const mockSocket = createMockSocket('socket-2', 'user-2');  // Player 2's socket

      // Note: games[gameId].turn is 'user-1', so it's player 1's turn

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      // ========== ACT (Execute - player 2 tries to submit) ==========
      await (wsManager as any).handleSubmitWord(mockSocket, {
        gameId,
        word: 'APPLE',
        gameGrid: games[gameId].gameGrid,
        selectedCells: [{ row: 0, column: 0 }, { row: 0, column: 1 }],
        newLetterCell: { row: 0, column: 0 }
      });

      // ========== ASSERT (Verify) ==========

      // 1. Verify error logged (out-of-turn attempt detected)
      expect(consoleErrorSpy).toHaveBeenCalled();

      // 2. Verify game state resent to player (resync client)
      expect(mockSocket.emit).toHaveBeenCalledWith('game-state-update', expect.any(Object));

      // 3. Verify turn NOT switched (still player 1's turn)
      expect(games[gameId].turn).toBe('user-1');

      consoleErrorSpy.mockRestore();
    });

    /**
     * TEST: Error handling - game not found
     *
     * SCENARIO:
     * - Player tries to submit word for non-existent game
     *
     * EXPECTED BEHAVIOR:
     * - Failure message sent to player
     * - No crash
     */
    it('should handle game not found', async () => {
      // ========== ARRANGE (Setup) ==========
      const mockSocket = createMockSocket('socket-1', 'user-1');
      mockSocket.emit = jest.fn();

      // ========== ACT (Execute with invalid gameId) ==========
      await (wsManager as any).handleSubmitWord(mockSocket, {
        gameId: 'invalid-game',  // This game doesn't exist in games{}
        word: 'APPLE',
        gameGrid: [],
        selectedCells: [{ row: 0, column: 0 }],
        newLetterCell: { row: 0, column: 0 }
      });

      // ========== ASSERT (Verify) ==========

      // Verify failure message sent
      expect(mockSocket.emit).toHaveBeenCalledWith('submit-word-failure', 'Game not found');
    });

    /**
     * TEST: Score calculation based on word length
     *
     * SCENARIO:
     * - Player submits "HELLOS" (6 letters)
     *
     * EXPECTED BEHAVIOR:
     * - Score increases by 6 (one point per letter)
     *
     * WHY: Score = word length. This is the core scoring mechanic.
     */
    it('should calculate score correctly based on word length', async () => {
      // ========== ARRANGE (Setup) ==========
      const gameId = 'game-active';
      const mockSocket = createMockSocket('socket-1', 'user-1');

      // Mock Word.findOne to accept any word
      mockWord.findOne = jest.fn().mockResolvedValue({ word: 'test' });

      const mockIo = (wsManager as any).getIoInstance();
      mockIo.to = jest.fn(() => ({ emit: jest.fn() }));

      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.resetTimer = jest.fn();

      // Mock checkGameEnd to avoid side effects
      jest.spyOn(wsManager as any, 'checkGameEnd').mockResolvedValue(undefined);

      // ========== ACT (Execute - submit 6-letter word) ==========
      await (wsManager as any).handleSubmitWord(mockSocket, { gameId, ...HELLOS });

      // ========== ASSERT (Verify) ==========

      // Verify score increased by word length (6)
      expect(games[gameId].player1.score).toBe(6);
    });

    /**
     * TEST: Error handling - database failure
     *
     * SCENARIO:
     * - Player submits word
     * - Word.findOne() throws database error (e.g., MongoDB connection lost)
     *
     * EXPECTED BEHAVIOR:
     * - Error logged to console
     * - Generic failure message sent to player (don't expose internal errors)
     * - Game doesn't crash
     */
    it('should handle database error gracefully', async () => {
      // ========== ARRANGE (Setup) ==========
      const gameId = 'game-active';
      const mockSocket = createMockSocket('socket-1', 'user-1');

      // Mock Word.findOne to throw database error
      mockWord.findOne = jest.fn().mockRejectedValue(new Error('Database error'));

      mockSocket.emit = jest.fn();
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      // ========== ACT (Execute) ==========
      await (wsManager as any).handleSubmitWord(mockSocket, { gameId, ...LOW });

      // ========== ASSERT (Verify) ==========

      // 1. Verify error logged internally (for debugging)
      expect(consoleErrorSpy).toHaveBeenCalled();

      // 2. Verify generic error sent to player (security: don't expose DB details)
      expect(mockSocket.emit).toHaveBeenCalledWith('submit-word-failure', 'Error processing your action');

      consoleErrorSpy.mockRestore();
    });

    /**
     * TEST: Input validation - missing gameId
     *
     * SCENARIO:
     * - Client sends malformed request without gameId
     *
     * EXPECTED BEHAVIOR:
     * - Error logged
     * - Failure message sent to player
     * - No crash
     */
    it('should handle missing gameId', async () => {
      // ========== ARRANGE (Setup) ==========
      const mockSocket = createMockSocket('socket-1', 'user-1');
      mockSocket.emit = jest.fn();

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      // ========== ACT (Execute with undefined gameId) ==========
      await (wsManager as any).handleSubmitWord(mockSocket, {
        // gameId is missing
        word: 'APPLE',
        gameGrid: [],
        selectedCells: [{ row: 0, column: 0 }],
        newLetterCell: { row: 0, column: 0 }
      });

      // ========== ASSERT (Verify) ==========

      // 1. Verify error logged
      expect(consoleErrorSpy).toHaveBeenCalled();

      // 2. Verify specific failure message sent
      expect(mockSocket.emit).toHaveBeenCalledWith('submit-word-failure', 'Game ID is missing');

      consoleErrorSpy.mockRestore();
    });

    /**
     * FORGED MOVES
     *
     * The client's checks can be bypassed by anyone sending socket events
     * directly, so the server validates every move against its own grid.
     * (Before this, it copied the client's whole gameGrid over the board.)
     */
    describe('forged moves', () => {
      const HELLO_GRID = [
        ['', '', '', '', ''],
        ['', '', '', '', ''],
        ['H', 'E', 'L', 'L', 'O'],
        ['', '', '', '', ''],
        ['', '', '', '', '']
      ];

      let mockSocket: any;

      beforeEach(() => {
        mockSocket = createMockSocket('socket-1', 'user-1');
        mockSocket.emit = jest.fn();
        const mockIo = (wsManager as any).getIoInstance();
        mockIo.to = jest.fn(() => ({ emit: jest.fn() }));
        (wsManager as any).timerManager.resetTimer = jest.fn();
        jest.spyOn(wsManager as any, 'checkGameEnd').mockResolvedValue(undefined);
      });

      it('ignores the grid the client sends and places only the new letter', async () => {
        const gameId = 'game-active';
        const forgedGrid = HELLO_GRID.map((row) => row.map(() => 'Z'));

        await (wsManager as any).handleSubmitWord(mockSocket, { gameId, ...LOW, gameGrid: forgedGrid });

        const expected = HELLO_GRID.map((row) => [...row]);
        expected[3][4] = 'W';
        expect(games[gameId].gameGrid).toEqual(expected);
        expect(games[gameId].player1.score).toBe(3);
      });

      it('rejects a word that does not match the letters on the board', async () => {
        const gameId = 'game-active';

        // Claims X where the board has L
        await (wsManager as any).handleSubmitWord(mockSocket, { gameId, ...LOW, word: 'XOW' });

        expect(mockSocket.emit).toHaveBeenCalledWith('submit-word-failure', "Word doesn't match selection");
        expect(mockWord.findOne).not.toHaveBeenCalled();
        expect(games[gameId].turn).toBe('user-1');
        expect(games[gameId].gameGrid).toEqual(HELLO_GRID);
      });

      it('rejects placing the new letter on a cell that already has one', async () => {
        const gameId = 'game-active';

        // "Places" A on top of the O at [2][4]
        await (wsManager as any).handleSubmitWord(mockSocket, {
          gameId,
          word: 'LA',
          selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }],
          newLetterCell: { row: 2, column: 4 }
        });

        expect(mockSocket.emit).toHaveBeenCalledWith('submit-word-failure', 'Invalid move');
        expect(games[gameId].turn).toBe('user-1');
        expect(games[gameId].gameGrid).toEqual(HELLO_GRID);
      });

      it('rejects letters that are not connected', async () => {
        const gameId = 'game-active';

        // H and O are both on the board but not next to each other
        await (wsManager as any).handleSubmitWord(mockSocket, {
          gameId,
          word: 'HOW',
          selectedCells: [{ row: 2, column: 0 }, { row: 2, column: 4 }, { row: 3, column: 4 }],
          newLetterCell: { row: 3, column: 4 }
        });

        expect(mockSocket.emit).toHaveBeenCalledWith('submit-word-failure', 'Letters must be connected');
        expect(games[gameId].turn).toBe('user-1');
      });
    });
  });

  describe('handleTurnExpiry()', () => {
    beforeEach(() => {
      // Setup active game, player 1 to move
      games['game-active'] = {
        player1: {
          id: 'user-1',
          userName: 'player1',
          score: 7,
          selectedCells: [],
          words: ['LETTER'],
          country: null
        },
        player2: {
          id: 'user-2',
          userName: 'player2',
          score: 0,
          selectedCells: [],
          words: [],
          country: null
        },
        gameGrid: [
          ['', '', '', '', ''],
          ['', '', '', '', ''],
          ['H', 'E', 'L', 'L', 'O'],
          ['', '', '', '', ''],
          ['', '', '', '', '']
        ],
        turn: 'user-1',
        lastSubmittedWord: 'LETTER',
        lastSubmittedCells: [{ row: 0, column: 0 }],
        lastNewLetterCell: { row: 0, column: 0 },
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: [],
        wordDefinitions: {}
      };

      onlineUsers.set('user-1', 'socket-1');
      onlineUsers.set('user-2', 'socket-2');
    });

    /**
     * TEST: Missing a turn leaves a visible placeholder
     *
     * SCENARIO:
     * - Game is active, it's player 1's turn
     * - Player 1's timer expires without a submission
     *
     * EXPECTED BEHAVIOR:
     * 1. A "---" placeholder is added to the player who missed (player 1)
     * 2. The missed player's score is unchanged (no points for a miss)
     * 3. Turn switches to player 2
     * 4. The stale last-submitted highlight is cleared
     * 5. Both players receive an updated game state so the placeholder renders
     */
    it('should add a placeholder for the player who missed their turn', () => {
      // ========== ARRANGE ==========
      const gameId = 'game-active';

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.resetTimer = jest.fn();

      // ========== ACT ==========
      (wsManager as any).handleTurnExpiry(gameId);

      // ========== ASSERT ==========

      // 1. Placeholder added to the player who missed (player 1)
      expect(games[gameId].player1.words).toEqual(['LETTER', MISSED_TURN_PLACEHOLDER]);

      // 2. Player 2 (whose turn it now is) gets nothing
      expect(games[gameId].player2.words).toEqual([]);

      // 3. Score unchanged - a miss earns no points
      expect(games[gameId].player1.score).toBe(7);

      // 4. Turn switched to player 2
      expect(games[gameId].turn).toBe('user-2');

      // 5. Stale last-submitted highlight cleared
      expect(games[gameId].lastSubmittedWord).toBe('');
      expect(games[gameId].lastSubmittedCells).toEqual([]);
      expect(games[gameId].lastNewLetterCell).toBeNull();

      // 6. Both players received an updated game state
      const stateUpdates = emitCalls.filter(c => c.event === 'game-state-update');
      expect(stateUpdates).toHaveLength(2);

      // 7. Both players were notified of the turn change
      const turnExpired = emitCalls.filter(c => c.event === 'turn-expired');
      expect(turnExpired).toHaveLength(2);
      expect(turnExpired[0].data).toEqual({ turn: 'user-2' });
    });

    /**
     * TEST: A second consecutive miss is attributed to the new current player
     */
    it('should attribute a second miss to player 2', () => {
      const gameId = 'game-active';
      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.resetTimer = jest.fn();

      (wsManager as any).handleTurnExpiry(gameId);  // player 1 misses
      (wsManager as any).handleTurnExpiry(gameId);  // player 2 misses

      expect(games[gameId].player1.words).toEqual(['LETTER', MISSED_TURN_PLACEHOLDER]);
      expect(games[gameId].player2.words).toEqual([MISSED_TURN_PLACEHOLDER]);
      expect(games[gameId].turn).toBe('user-1');  // back to player 1
    });

    /**
     * TEST: Reaching the missed-turn limit forfeits the game
     *
     * SCENARIO:
     * - Player 1 has already missed once and it is their turn again
     * - Player 1's timer expires a second time (MAX_MISSED_TURNS = 2)
     *
     * EXPECTED BEHAVIOR (same outcome as quitting):
     * 1. Player 1 loses, player 2 wins (updateUserStats with 'player2Wins')
     * 2. Both players get "game-ended" with a missed-turns reason
     * 3. Timer is cleared and NOT restarted
     * 4. Game is cleaned up
     */
    it('should forfeit the game when a player reaches the missed-turn limit', async () => {
      const gameId = 'game-active';
      // Player 1 already missed once earlier; it is their turn again.
      games[gameId].player1.words = ['LETTER', MISSED_TURN_PLACEHOLDER];
      games[gameId].turn = 'user-1';

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => emitCalls.push({ socketId, event, data }))
      }));

      const mockTimerManager = (wsManager as any).timerManager;
      mockTimerManager.clearTimer = jest.fn();
      mockTimerManager.resetTimer = jest.fn();

      const updateStatsSpy = jest.spyOn(wsManager as any, 'updateUserStats')
        .mockResolvedValue({ player1Change: -16, player2Change: 16 });
      const collectPassportSpy = jest.spyOn(wsManager as any, 'collectPassport')
        .mockResolvedValue(undefined);

      // ========== ACT ==========
      await (wsManager as any).handleTurnExpiry(gameId);

      // ========== ASSERT ==========

      // 1. Player 1 (who missed twice) loses, player 2 wins
      expect(updateStatsSpy).toHaveBeenCalledWith('user-1', 'user-2', 'player2Wins');

      // 2. Both players notified with a missed-turns reason
      const gameEndEvents = emitCalls.filter(c => c.event === 'game-ended');
      expect(gameEndEvents).toHaveLength(2);

      const p1Event = gameEndEvents.find(e => e.socketId === 'socket-1');
      expect(p1Event.data.result).toBe('lose');
      expect(p1Event.data.reason).toContain(`missed ${MAX_MISSED_TURNS} turns`);

      const p2Event = gameEndEvents.find(e => e.socketId === 'socket-2');
      expect(p2Event.data.result).toBe('win');
      expect(p2Event.data.reason).toContain(`missed ${MAX_MISSED_TURNS} turns`);

      // 3. Timer cleared, no new turn timer started
      expect(mockTimerManager.clearTimer).toHaveBeenCalledWith(gameId);
      expect(mockTimerManager.resetTimer).not.toHaveBeenCalled();

      // 4. Game cleaned up
      expect(games[gameId]).toBeUndefined();

      updateStatsSpy.mockRestore();
      collectPassportSpy.mockRestore();
    });
  });
});
