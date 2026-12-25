/**
 * WebSocketManager Invite Flow Tests
 *
 * PURPOSE:
 * These tests verify the game invitation system works correctly - sending invites,
 * accepting them, creating games, and handling edge cases like offline users.
 *
 * WHAT WE'RE TESTING:
 * - handleSendInvite() - User sends invitation to another player
 * - handleAcceptInvite() - User accepts an invitation and game gets created
 * - handleCancelPreGame() - User cancels pre-game lobby
 *
 * WHY THESE TESTS MATTER:
 * The invite flow is critical - if it breaks, players can't start games!
 * We need to ensure invites work for all combinations: guest-to-guest,
 * guest-to-registered, registered-to-registered, etc.
 */

import WebSocketManager from '../../WebSocketManager';
import { clearGuests, seedGuest } from '../helpers/fakeGuestModel';
import { Server as HTTPServer } from 'http';
import { EventEmitter } from 'events';
import User from '../../../models/User';

// ============================================================================
// MOCKING SETUP
// ============================================================================
// We mock external dependencies so we can test WebSocketManager in isolation
// without needing a real database, real Socket.io connections, etc.

// Mock database models (we don't want to hit MongoDB during tests)
jest.mock('../../../models/User');
jest.mock('../../../models/Word');

// Mock timer (we don't want real timers in tests)
jest.mock('../../TimerManager');
jest.mock('../../../models/Guest', () => require('../helpers/fakeGuestModel').fakeGuestModule);
jest.mock('../../../models/Game', () => require('../helpers/fakeGameModel').fakeGameModule);

// Mock the global state (we control the online users and games in tests)
jest.mock('../../state', () => ({
  onlineUsers: new Map(),  // Maps userId -> socketId
  games: {}                 // Maps gameId -> game object
}));

// Mock utility functions (we control word generation; Elo maths in ../../elo is real)
jest.mock('../../utils', () => ({
  getRandomWord: jest.fn().mockResolvedValue('APPLE'),  // Always return "APPLE" as starting word
  getCountryFromRequest: jest.fn().mockReturnValue(null)
}));

import { onlineUsers, games } from '../../state';
const mockUser = User as jest.Mocked<typeof User>;

// ============================================================================
// HELPER TYPES & FUNCTIONS
// ============================================================================

/**
 * Mock Socket interface
 * We create fake Socket.io sockets for testing without real connections
 */
interface MockSocket {
  id: string;           // Socket ID (like "socket-1")
  emit: jest.Mock;      // Mocked emit function to verify what events are sent
  data: { userId?: string }; // What the handshake verified: the user acting on this socket
}

/**
 * Creates a mock Socket.io socket object
 * This simulates a WebSocket connection without needing a real one
 *
 * @param socketId - The ID for this socket (e.g., "socket-1")
 * @param userId - The token-verified user (socket.data.userId); handlers act as this user
 * @returns A mock socket with jest spy functions
 */
function createMockSocket(socketId: string, userId?: string): MockSocket {
  return {
    id: socketId,
    emit: jest.fn(),  // We can check what events were emitted with expect(socket.emit).toHaveBeenCalledWith(...)
    data: userId ? { userId } : {}
  };
}

/** The same socket, verified as `userId` (as the handshake would leave it). */
function asUser(socket: MockSocket, userId: string): MockSocket {
  socket.data = { userId };
  return socket;
}

describe('WebSocketManager - Invite Flow', () => {
  // We test the REAL WebSocketManager class, not a mock
  let wsManager: WebSocketManager;
  let mockHttpServer: HTTPServer;

  /**
   * SETUP - Runs before EACH test
   *
   * Why we do this:
   * - Each test should start with a clean slate (no leftover state from previous tests)
   * - We create a fresh WebSocketManager instance for each test
   * - This ensures tests don't interfere with each other
   */
  beforeEach(() => {
    // 1. Clear global state from previous tests
    onlineUsers.clear();  // Remove all users from "online" list
    Object.keys(games).forEach(key => delete games[key]);  // Delete all games

    // 2. Reset all Jest mocks (clear call history)
    jest.clearAllMocks();

    // 3. Mock User.find to return empty array by default
    //    (Mongoose requires chaining .lean() after .find())
    mockUser.find = jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue([])  // No users by default
    });

    // 4. Create a fake HTTP server
    //    WebSocketManager needs an HTTP server to attach Socket.io to
    //    We use EventEmitter as a simple mock since we don't need real HTTP
    mockHttpServer = Object.assign(new EventEmitter(), {
      close: jest.fn((callback?: () => void) => {
        if (callback) callback();
      })
    }) as any;

    // 5. Create the REAL WebSocketManager instance
    //    This is the actual code we're testing!
    wsManager = new WebSocketManager(mockHttpServer);
  });

  /**
   * CLEANUP - Runs after EACH test
   *
   * Why we do this:
   * - WebSocketManager starts background timers and Socket.io connections
   * - We need to clean these up to avoid memory leaks and hanging tests
   * - Jest will warn if we don't close all async operations
   */
  afterEach((done) => {
    if (wsManager) {
      // Stop the guest data cleanup interval (otherwise it keeps running)
      (wsManager as any).stopCleanup();

      // Close the Socket.io server
      const io = (wsManager as any).getIoInstance();
      if (io) {
        io.close(() => done());  // Async close, then call done()
      } else {
        done();
      }
    } else {
      done();
    }
  });

  describe('handleSendInvite()', () => {
    /**
     * TEST: Basic invite flow works
     *
     * SCENARIO:
     * - User 123 sends a game invite to User 456
     * - Both users are online
     *
     * EXPECTED BEHAVIOR:
     * 1. Recipient gets a "receive-invite" event via Socket.io
     * 2. Invite is stored in pendingInvites map (so recipient sees it if they refresh)
     * 3. Invite is tracked in sentInvites map (so sender knows they sent it)
     */
    it('should send invite to online user', async () => {
      // ========== ARRANGE (Setup) ==========
      const senderId = 'user-123';
      const recipientId = 'user-456';

      // Put both users online
      onlineUsers.set(senderId, 'socket-1');      // Sender is connected via socket-1
      onlineUsers.set(recipientId, 'socket-2');   // Recipient is connected via socket-2

      // Mock getUserDetails on inviteManager to return sender info
      const inviteManager = (wsManager as any).inviteManager;
      jest.spyOn(inviteManager as any, 'getUserDetails').mockResolvedValue({
        id: senderId,
        userName: 'sender',
        rating: 1000
      });

      // Create a mock socket for the sender
      const mockSocket = createMockSocket('socket-1');

      // Mock Socket.io's io.to() method to capture what events are emitted
      // io.to(socketId).emit(event, data) sends events to specific sockets
      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];  // We'll track all emits here
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });  // Record the emit
        })
      }));

      // ========== ACT (Execute the code we're testing) ==========
      await inviteManager.handleSendInvite(asUser(mockSocket, senderId), {
        fromUserId: senderId,
        toUserId: recipientId
      });

      // ========== ASSERT (Verify the results) ==========

      // 1. Verify "receive-invite" event was sent to recipient's socket
      const receiveInvites = emitCalls.filter(c => c.event === 'receive-invite');
      expect(receiveInvites).toHaveLength(1);  // Should be exactly 1 invite event
      expect(receiveInvites[0].socketId).toBe('socket-2');  // Sent to recipient's socket
      expect(receiveInvites[0].data.fromUserId).toBe(senderId);  // Contains sender ID
      expect(receiveInvites[0].data.fromUserName).toBe('sender');  // Contains sender username

      // 2. Verify invite was stored in pendingInvites (for persistence/reconnection)
      const pendingInvites = inviteManager.getPendingInvites(recipientId);
      expect(pendingInvites).toHaveLength(1);
      expect(pendingInvites[0].fromUserId).toBe(senderId);

      // 3. Verify invite was tracked in sentInvites (sender knows they sent it)
      const sentInvites = inviteManager.getSentInvites(senderId);
      expect(sentInvites).toContain(recipientId);
    });

    it('should handle invite to offline user', async () => {
      const senderId = 'user-1';
      const offlineUserId = 'user-offline';

      onlineUsers.set(senderId, 'socket-1');
      // offlineUserId is NOT in onlineUsers

      const mockSocket = createMockSocket('socket-1');
      const mockIo = (wsManager as any).getIoInstance();
      const emitSpy = jest.fn();
      mockIo.to = jest.fn().mockReturnValue({ emit: emitSpy });

      // Execute
      const inviteManager = (wsManager as any).inviteManager;
      await inviteManager.handleSendInvite(asUser(mockSocket, senderId), {
        fromUserId: senderId,
        toUserId: offlineUserId
      });

      // Verify no invite emitted (silent fail)
      expect(mockIo.to).not.toHaveBeenCalled();
    });

    it('should handle guest sending invite', async () => {
      const guestId = 'guest-abc';
      const recipientId = 'user-123';

      onlineUsers.set(guestId, 'socket-1');
      onlineUsers.set(recipientId, 'socket-2');

      const inviteManager = (wsManager as any).inviteManager;
      jest.spyOn(inviteManager as any, 'getUserDetails').mockResolvedValue({
        id: guestId,
        userName: 'Guest-abc123',
        rating: 1000
      });

      const mockSocket = createMockSocket('socket-1');
      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // Execute
      await inviteManager.handleSendInvite(asUser(mockSocket, guestId), {
        fromUserId: guestId,
        toUserId: recipientId
      });

      // Verify invite sent
      const receiveInvites = emitCalls.filter(c => c.event === 'receive-invite');
      expect(receiveInvites).toHaveLength(1);
      expect(receiveInvites[0].data.fromUserName).toContain('Guest');
    });

    it('should track multiple invites from same sender', async () => {
      const senderId = 'user-1';
      const recipient1 = 'user-2';
      const recipient2 = 'user-3';

      onlineUsers.set(senderId, 'socket-1');
      onlineUsers.set(recipient1, 'socket-2');
      onlineUsers.set(recipient2, 'socket-3');

      const inviteManager = (wsManager as any).inviteManager;
      jest.spyOn(inviteManager as any, 'getUserDetails').mockResolvedValue({
        id: senderId,
        userName: 'sender',
        rating: 1000
      });

      const mockSocket = createMockSocket('socket-1');
      const mockIo = (wsManager as any).getIoInstance();
      mockIo.to = jest.fn().mockReturnValue({ emit: jest.fn() });

      // Send two invites
      await inviteManager.handleSendInvite(asUser(mockSocket, senderId), {
        fromUserId: senderId,
        toUserId: recipient1
      });

      await inviteManager.handleSendInvite(asUser(mockSocket, senderId), {
        fromUserId: senderId,
        toUserId: recipient2
      });

      // Verify both tracked
      const sentInvites = inviteManager.getSentInvites(senderId);
      expect(sentInvites).toHaveLength(2);
      expect(sentInvites).toContain(recipient1);
      expect(sentInvites).toContain(recipient2);
    });
  });

  describe('handleAcceptInvite()', () => {
    /**
     * TEST: Accepting an invite creates a game
     *
     * SCENARIO:
     * - User 1 sent an invite to User 2
     * - User 2 accepts the invite
     *
     * EXPECTED BEHAVIOR:
     * 1. A new game object is created in the games map
     * 2. Game has both players' info ((id, userName, score))
     * 3. Game has a 5x5 grid with starting word in middle row
     * 4. Both players receive "pre-game" event to show lobby
     * 5. Pre-game event includes rating changes preview
     */
    it('should create game and emit pre-game to both players', async () => {
      // ========== ARRANGE (Setup) ==========
      const inviterId = 'user-1';
      const inviteeId = 'user-2';

      // Both users are online
      onlineUsers.set(inviterId, 'socket-1');
      onlineUsers.set(inviteeId, 'socket-2');

      // Set up pending invite via inviteManager (required for accept to work)
      const inviteManager = (wsManager as any).inviteManager;
      // Simulate a sent invite by directly setting internal state
      (inviteManager as any).pendingInvites.set(inviteeId, [{ fromUserId: inviterId, fromUserName: 'inviter@test.com' }]);

      // Mock getUserDetails to return both users' info
      // mockResolvedValueOnce = first call returns this, second call returns next one
      jest.spyOn(wsManager as any, 'getUserDetails')
        .mockResolvedValueOnce({ id: inviterId, userName: 'inviter', rating: 1000 })
        .mockResolvedValueOnce({ id: inviteeId, userName: 'invitee', rating: 1050 });

      // Create mock socket for invitee (person accepting invite)
      const mockSocket = createMockSocket('socket-2');
      mockSocket.emit = jest.fn();

      // Track all socket emissions
      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // ========== ACT (Execute) ==========
      await inviteManager.handleAcceptInvite(asUser(mockSocket, inviteeId), {
        fromUserId: inviterId,
        toUserId: inviteeId
      });

      // ========== ASSERT (Verify) ==========

      // 1. Verify a game was created
      const gameId = Object.keys(games)[0];
      expect(gameId).toBeDefined();  // Game exists

      // 2. Verify game has correct player info
      expect(games[gameId].player1.id).toBe(inviterId);
      expect(games[gameId].player2.id).toBe(inviteeId);

      // 3. Verify game grid was initialized with starting word in middle row
      //    (Our mock always returns "APPLE" as the starting word)
      expect(games[gameId].gameGrid[2]).toEqual(['A', 'P', 'P', 'L', 'E']);

      // 4. Verify pre-game event was sent to both players via io.to()
      const preGameEvents = emitCalls.filter(c => c.event === 'pre-game');
      expect(preGameEvents).toHaveLength(2);  // One to each player

      // 5. Verify pre-game events contain correct data
      expect(preGameEvents[0].data).toEqual(expect.objectContaining({
        gameId,
        player1: expect.objectContaining({ id: inviterId }),
        player2: expect.objectContaining({ id: inviteeId })
      }));
    });

    it('should include rating changes in pre-game event', async () => {
      const inviterId = 'user-1';
      const inviteeId = 'user-2';

      onlineUsers.set(inviterId, 'socket-1');
      onlineUsers.set(inviteeId, 'socket-2');

      // Set up pending invite via inviteManager (required for accept to work)
      const inviteManager = (wsManager as any).inviteManager;
      (inviteManager as any).pendingInvites.set(inviteeId, [{ fromUserId: inviterId, fromUserName: 'inviter@test.com' }]);

      jest.spyOn(wsManager as any, 'getUserDetails')
        .mockResolvedValueOnce({ id: inviterId, userName: 'inviter', rating: 1200 })
        .mockResolvedValueOnce({ id: inviteeId, userName: 'invitee', rating: 1000 });

      const mockSocket = createMockSocket('socket-2');
      mockSocket.emit = jest.fn();

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // Execute
      await inviteManager.handleAcceptInvite(asUser(mockSocket, inviteeId), {
        fromUserId: inviterId,
        toUserId: inviteeId
      });

      // Verify ratingChanges included in pre-game events
      const preGameEvents = emitCalls.filter(c => c.event === 'pre-game');
      expect(preGameEvents.length).toBeGreaterThan(0);
      expect(preGameEvents[0].data).toEqual(expect.objectContaining({
        ratingChanges: expect.objectContaining({
          player1: expect.any(Object),
          player2: expect.any(Object)
        })
      }));
    });

    it('should handle guest accepting registered invite', async () => {
      const registeredId = 'user-123';
      const guestId = 'guest-abc';

      onlineUsers.set(registeredId, 'socket-1');
      onlineUsers.set(guestId, 'socket-2');

      // Set up pending invite via inviteManager (required for accept to work)
      const inviteManager = (wsManager as any).inviteManager;
      (inviteManager as any).pendingInvites.set(guestId, [{ fromUserId: registeredId, fromUserName: 'user@test.com' }]);

      // Set guest rating via guestManager
      const guestManager = (wsManager as any).guestManager;
      seedGuest(guestId, { rating: 1100 });

      jest.spyOn(wsManager as any, 'getUserDetails')
        .mockResolvedValueOnce({ id: registeredId, userName: 'testuser', rating: 1000 })
        .mockResolvedValueOnce({ id: guestId, userName: 'Guest-abc123', rating: 1100 });

      const mockSocket = createMockSocket('socket-2');
      mockSocket.emit = jest.fn();

      const mockIo = (wsManager as any).getIoInstance();
      mockIo.to = jest.fn().mockReturnValue({ emit: jest.fn() });

      // Execute
      await inviteManager.handleAcceptInvite(asUser(mockSocket, guestId), {
        fromUserId: registeredId,
        toUserId: guestId
      });

      // Verify game created with guest
      const gameId = Object.keys(games)[0];
      expect(games[gameId].player2.id).toBe(guestId);
      expect(games[gameId].player2.userName).toContain('Guest');
    });

    it('should handle two guests accepting', async () => {
      const guest1Id = 'guest-1';
      const guest2Id = 'guest-2';

      onlineUsers.set(guest1Id, 'socket-1');
      onlineUsers.set(guest2Id, 'socket-2');

      // Set up pending invite via inviteManager (required for accept to work)
      const inviteManager = (wsManager as any).inviteManager;
      (inviteManager as any).pendingInvites.set(guest2Id, [{ fromUserId: guest1Id, fromUserName: 'Guest-1' }]);

      const guestManager = (wsManager as any).guestManager;
      seedGuest(guest1Id, { rating: 1000 });
      seedGuest(guest2Id, { rating: 1000 });

      jest.spyOn(wsManager as any, 'getUserDetails')
        .mockResolvedValueOnce({ id: guest1Id, userName: 'Guest-1', rating: 1000 })
        .mockResolvedValueOnce({ id: guest2Id, userName: 'Guest-2', rating: 1000 });

      const mockSocket = createMockSocket('socket-2');
      mockSocket.emit = jest.fn();

      const mockIo = (wsManager as any).getIoInstance();
      mockIo.to = jest.fn().mockReturnValue({ emit: jest.fn() });

      // Execute
      await inviteManager.handleAcceptInvite(asUser(mockSocket, guest2Id), {
        fromUserId: guest1Id,
        toUserId: guest2Id
      });

      // Verify game created
      const gameId = Object.keys(games)[0];
      expect(gameId).toBeDefined();
    });

    it('should handle inviter offline', async () => {
      const inviterId = 'user-offline';
      const inviteeId = 'user-2';

      // Only invitee is online
      onlineUsers.set(inviteeId, 'socket-2');

      const mockSocket = createMockSocket('socket-2');
      mockSocket.emit = jest.fn();

      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();

      // Execute
      const inviteManager = (wsManager as any).inviteManager;
      await inviteManager.handleAcceptInvite(asUser(mockSocket, inviteeId), {
        fromUserId: inviterId,
        toUserId: inviteeId
      });

      // Verify no game created
      expect(Object.keys(games)).toHaveLength(0);

      consoleLogSpy.mockRestore();
    });

    it('should emit error on getUserDetails failure', async () => {
      const inviterId = 'user-1';
      const inviteeId = 'user-2';

      onlineUsers.set(inviterId, 'socket-1');
      onlineUsers.set(inviteeId, 'socket-2');

      // Set up pending invite via inviteManager (required for accept to work)
      const inviteManager = (wsManager as any).inviteManager;
      (inviteManager as any).pendingInvites.set(inviteeId, [{ fromUserId: inviterId, fromUserName: 'inviter@test.com' }]);

      // Mock getUserDetails to throw an error
      jest.spyOn(wsManager as any, 'getUserDetails').mockRejectedValue(new Error('DB error'));

      const mockSocket = createMockSocket('socket-2');
      mockSocket.emit = jest.fn();

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      // Execute
      await inviteManager.handleAcceptInvite(asUser(mockSocket, inviteeId), {
        fromUserId: inviterId,
        toUserId: inviteeId
      });

      // Verify error emitted
      expect(mockSocket.emit).toHaveBeenCalledWith(
        'accept-invite-failure',
        'An error occurred while processing the invite.'
      );
      expect(consoleErrorSpy).toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });

    it('should clean up invites after acceptance', async () => {
      const inviterId = 'user-1';
      const inviteeId = 'user-2';

      onlineUsers.set(inviterId, 'socket-1');
      onlineUsers.set(inviteeId, 'socket-2');

      // Set up invites via inviteManager
      const inviteManager = (wsManager as any).inviteManager;
      (inviteManager as any).pendingInvites.set(inviteeId, [{ fromUserId: inviterId, fromUserName: 'test' }]);
      (inviteManager as any).sentInvites.set(inviterId, [inviteeId]);

      jest.spyOn(wsManager as any, 'getUserDetails')
        .mockResolvedValueOnce({ id: inviterId, userName: 'inviter', rating: 1000 })
        .mockResolvedValueOnce({ id: inviteeId, userName: 'invitee', rating: 1000 });

      // Mock cleanup methods on inviteManager
      const cleanupSpy = jest.spyOn(inviteManager, 'cleanupInvitesForPlayer');
      const broadcastCleanupSpy = jest.spyOn(inviteManager, 'broadcastInviteCleanup');

      const mockSocket = createMockSocket('socket-2');
      mockSocket.emit = jest.fn();

      const mockIo = (wsManager as any).getIoInstance();
      mockIo.to = jest.fn().mockReturnValue({ emit: jest.fn() });

      // Execute
      await inviteManager.handleAcceptInvite(asUser(mockSocket, inviteeId), {
        fromUserId: inviterId,
        toUserId: inviteeId
      });

      // Verify cleanup called
      expect(cleanupSpy).toHaveBeenCalledWith(inviterId);
      expect(cleanupSpy).toHaveBeenCalledWith(inviteeId);
      expect(broadcastCleanupSpy).toHaveBeenCalledWith(inviterId);
      expect(broadcastCleanupSpy).toHaveBeenCalledWith(inviteeId);
    });
  });

  describe('handleCancelPreGame()', () => {
    it('should emit pre-game-cancelled to both players', () => {
      const gameId = 'game-pregame';
      games[gameId] = {
        player1: { id: 'user-1', userName: 'player1', score: 0, selectedCells: [], words: [], country: null },
        player2: { id: 'user-2', userName: 'player2', score: 0, selectedCells: [], words: [], country: null },
        gameGrid: [],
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

      // Execute
      (wsManager as any).handleCancelPreGame(createMockSocket('socket-2', 'user-2'), { gameId });

      // Verify pre-game-cancelled emitted
      const cancelEvents = emitCalls.filter(c => c.event === 'pre-game-cancelled');
      expect(cancelEvents).toHaveLength(2);

      // Verify game deleted
      expect(games[gameId]).toBeUndefined();
    });

    it('should handle game not found gracefully', () => {
      const mockIo = (wsManager as any).getIoInstance();
      const toSpy = jest.spyOn(mockIo, 'to');

      // Execute with invalid gameId
      expect(() =>
        (wsManager as any).handleCancelPreGame(createMockSocket('socket-1', 'user-1'), { gameId: 'invalid' })
      ).not.toThrow();

      // Nothing to cancel, nobody notified
      expect(toSpy).not.toHaveBeenCalled();
    });
  });

  describe('createPreGame()', () => {
    /**
     * REGRESSION: game ids were `game-${Date.now()}`, so two games created in the
     * same millisecond (two matches made at once) shared an id — the second
     * overwrote the first, and one pair's "ready" landed on the other pair's game,
     * leaving both stuck in pre-game. Found by running the e2e suite in parallel.
     */
    it('gives games created in the same millisecond distinct ids', async () => {
      for (const [userId, socketId] of [['a', 's-a'], ['b', 's-b'], ['c', 's-c'], ['d', 's-d']]) {
        onlineUsers.set(userId, socketId);
      }
      jest.spyOn(wsManager as any, 'getUserDetails').mockImplementation(async (id: any) => ({
        id,
        userName: id,
        rating: 1000
      }));
      const mockIo = (wsManager as any).getIoInstance();
      mockIo.to = jest.fn().mockReturnValue({ emit: jest.fn() });
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);

      try {
        await Promise.all([
          (wsManager as any).createPreGame('a', 'b'),
          (wsManager as any).createPreGame('c', 'd')
        ]);
      } finally {
        nowSpy.mockRestore();
      }

      const created = Object.values(games) as any[];
      expect(created).toHaveLength(2);
      expect(created.map((g) => [g.player1.id, g.player2.id]).sort()).toEqual([
        ['a', 'b'],
        ['c', 'd']
      ]);
    });
  });
});
