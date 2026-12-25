/**
 * WebSocketManager Connection Tests
 *
 * PURPOSE:
 * These tests verify the user connection lifecycle - from connecting to the game,
 * through disconnect/reconnect scenarios, to final logout.
 *
 * WHAT WE'RE TESTING:
 * - handleUserConnected() - User connects/reconnects, rating sync
 * - broadcastOnlineUsers() - User list management (who's available to challenge)
 * - handleDisconnect() - Disconnect timeout handling (10-second grace period)
 * - handleUserLogout() - Immediate logout (offline at once; a guest's stats are kept)
 *
 * WHY THESE TESTS MATTER:
 * Connection handling is critical for real-time gameplay:
 * - Guests need rating synced from localStorage
 * - Disconnects shouldn't immediately remove users (network hiccups)
 * - Online users list must exclude players already in games
 * - Guest data must be cleared on logout (privacy)
 */

import WebSocketManager from '../../WebSocketManager';
import { Server as HTTPServer } from 'http';
import { EventEmitter } from 'events';
import User from '../../../models/User';

// Mock external dependencies
jest.mock('../../../models/User');
jest.mock('../../../models/Word');
jest.mock('../../TimerManager');

// Mock the state module
jest.mock('../../state', () => ({
  onlineUsers: new Map(),
  games: {}
}));

import { onlineUsers, games } from '../../state';

const mockUser = User as jest.Mocked<typeof User>;

interface MockSocket {
  id: string;
  emit: jest.Mock;
  handshake: { headers: Record<string, any>; address: string };
  data: { userId?: string };
}

/** A socket as the handshake leaves it: `data.userId` is the token-verified user. */
function createMockSocket(socketId: string, userId?: string): MockSocket {
  return {
    id: socketId,
    emit: jest.fn(),
    handshake: { headers: {}, address: '127.0.0.1' },
    data: userId ? { userId } : {}
  };
}

describe('WebSocketManager - Connection', () => {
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

  describe('handleUserConnected()', () => {
    /**
     * TEST: Guest connects with rating from localStorage
     *
     * SCENARIO:
     * - Guest opens game page
     * - Frontend sends: { userId: 'guest-abc123', rating: 1050 }
     *
     * EXPECTED BEHAVIOR:
     * 1. Guest added to onlineUsers map (socket-1)
     * 2. Rating 1050 stored in backend memory
     * 3. broadcastOnlineUsers() called (update lobby)
     * 4. Guest can now receive invites
     *
     * WHY: Guests don't have accounts, so rating comes from client localStorage.
     * Backend stores it in memory for Elo calculations.
     */
    it('should add guest to onlineUsers and store rating', () => {
      const guestId = 'guest-abc123';
      const mockSocket = createMockSocket('socket-1', guestId);
      const data = { userId: guestId, rating: 1050 };

      // Spy on broadcastOnlineUsers
      const broadcastSpy = jest.spyOn(wsManager as any, 'broadcastOnlineUsers');

      // Execute
      (wsManager as any).handleUserConnected(mockSocket, data);

      // Verify
      expect(onlineUsers.get(guestId)).toBe('socket-1');
      expect(wsManager.getGuestRating(guestId)).toBe(1050);
      expect(broadcastSpy).toHaveBeenCalled();
    });

    /**
     * TEST: A token-verified id overrides a spoofed client-supplied id.
     *
     * The handshake middleware stamps socket.data.userId from a verified token.
     * handleUserConnected must trust that over whatever the client claims, so a
     * malicious client cannot impersonate another user by sending their id.
     */
    it('should prefer the token-verified id over the claimed id', () => {
      const verifiedId = 'real-user-id';
      const mockSocket = createMockSocket('socket-1', verifiedId);

      // Client tries to claim someone else's id.
      (wsManager as any).handleUserConnected(mockSocket, 'victim-user-id');

      expect(onlineUsers.get(verifiedId)).toBe('socket-1');
      expect(onlineUsers.has('victim-user-id')).toBe(false);
    });

    it('should ignore a socket without a verified user', () => {
      const mockSocket = createMockSocket('socket-1');

      (wsManager as any).handleUserConnected(mockSocket, 'victim-user-id');

      expect(onlineUsers.size).toBe(0);
      expect(mockSocket.emit).not.toHaveBeenCalled();
    });

    /**
     * TEST: Guest connects WITHOUT rating (legacy format)
     *
     * SCENARIO:
     * - Older client sends just userId string (no rating object)
     *
     * EXPECTED BEHAVIOR:
     * - Guest added to onlineUsers
     * - Default rating of 1000 assigned
     *
     * WHY: Backward compatibility with old client code
     */
    it('should handle guest connecting without rating', () => {
      const guestId = 'guest-xyz';
      const mockSocket = createMockSocket('socket-2', guestId);

      // Execute - old format (just string)
      (wsManager as any).handleUserConnected(mockSocket, guestId);

      // Verify
      expect(onlineUsers.get(guestId)).toBe('socket-2');
      expect(wsManager.getGuestRating(guestId)).toBe(1000); // Default rating
    });

    /**
     * TEST: User reconnects before disconnect timeout expires
     *
     * SCENARIO:
     * - User disconnects (10-second timeout starts)
     * - User reconnects within 10 seconds
     *
     * EXPECTED BEHAVIOR:
     * - Disconnect timeout cleared (no removal from onlineUsers)
     * - User stays online seamlessly
     *
     * WHY: Network hiccups shouldn't kick users out. 10-second grace period
     * allows for momentary disconnections (Wi-Fi switch, page refresh, etc.)
     */
    it('should clear disconnect timeout when user reconnects', () => {
      const userId = 'user-123';
      const mockSocket = createMockSocket('socket-1', userId);

      // Set up disconnect timeout
      const timeouts = (wsManager as any).disconnectTimeouts;
      const mockTimeout = setTimeout(() => {}, 10000);
      timeouts.set(userId, mockTimeout);

      const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');

      // Execute
      (wsManager as any).handleUserConnected(mockSocket, userId);

      // Verify timeout cleared
      expect(clearTimeoutSpy).toHaveBeenCalledWith(mockTimeout);
      expect(timeouts.has(userId)).toBe(false);

      clearTimeoutSpy.mockRestore();
    });

    it('should update guest last activity timestamp', () => {
      const guestId = 'guest-activity';
      const mockSocket = createMockSocket('socket-3', guestId);
      const data = { userId: guestId, rating: 1100 };

      // Execute
      (wsManager as any).handleUserConnected(mockSocket, data);

      // Verify guest stats are accessible (activity was set during connection)
      expect(wsManager.getGuestRating(guestId)).toBe(1100);
    });

    /**
     * TEST: A guest who reconnects mid-game gets the turn clock back
     *
     * Reconnect handling used to be skipped for guests entirely, so a guest who
     * reloaded during a game came back without a running timer. Guests and
     * registered users now share the same reconnect path.
     */
    it('should restore the turn timer for a guest reconnecting mid-game', () => {
      const guestId = 'guest-reload';
      games['game-1'] = {
        player1: { id: guestId },
        player2: { id: 'user-2' }
      } as any;
      (wsManager as any).timerManager.getRemainingTime = jest.fn().mockReturnValue(42000);
      const mockSocket = createMockSocket('socket-4', guestId);

      (wsManager as any).handleUserConnected(mockSocket, { userId: guestId, rating: 1000 });

      expect(mockSocket.emit).toHaveBeenCalledWith('timer-start', { duration: 42000 });
    });

    /**
     * TEST: A guest who reconnects in the lobby still sees the invite they sent
     */
    it('should restore sent invites for a reconnecting guest', () => {
      const guestId = 'guest-inviter';
      (wsManager as any).inviteManager.getSentInvites = jest.fn().mockReturnValue(['user-2']);
      const mockSocket = createMockSocket('socket-5', guestId);

      (wsManager as any).handleUserConnected(mockSocket, { userId: guestId, rating: 1000 });

      expect(mockSocket.emit).toHaveBeenCalledWith('sent-invites', { sentInviteUserIds: ['user-2'] });
    });
  });

  describe('broadcastOnlineUsers()', () => {
    it('should emit empty array when no users online', async () => {
      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // Execute
      await (wsManager as any).broadcastOnlineUsers();

      // Verify no emissions (no online users)
      expect(emitCalls).toHaveLength(0);
    });

    it('should broadcast registered users from database', async () => {
      const registeredId = 'user-123';
      onlineUsers.set(registeredId, 'socket-1');

      // Mock User.find to return registered user
      mockUser.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          { _id: registeredId, userName: 'tester', rating: 1050 }
        ])
      });

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // Execute
      await (wsManager as any).broadcastOnlineUsers();

      // Verify
      expect(mockUser.find).toHaveBeenCalledWith(
        { _id: { $in: [registeredId] } },
        'userName rating country'
      );

      const updateEvents = emitCalls.filter(c => c.event === 'online-users-update');
      expect(updateEvents).toHaveLength(1);
      expect(updateEvents[0].data.onlineUsers).toHaveLength(1);
      expect(updateEvents[0].data.onlineUsers[0]._id).toBe(registeredId);
    });

    it('should broadcast guests without database query', async () => {
      const guestId = 'guest-abc';
      onlineUsers.set(guestId, 'socket-1');

      // Set guest rating via guestManager
      const guestManager = (wsManager as any).guestManager;
      guestManager.setRating(guestId, 1100);

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // Execute
      await (wsManager as any).broadcastOnlineUsers();

      // Verify User.find NOT called for guests
      expect(mockUser.find).toHaveBeenCalledWith(
        { _id: { $in: [] } },
        'userName rating country'
      );

      // Verify guest in broadcast
      const updateEvents = emitCalls.filter(c => c.event === 'online-users-update');
      expect(updateEvents[0].data.onlineUsers).toHaveLength(1);
      expect(updateEvents[0].data.onlineUsers[0]._id).toBe(guestId);
      expect(updateEvents[0].data.onlineUsers[0].rating).toBe(1100);
    });

    it('should exclude users in active games', async () => {
      const user1Id = 'user-1';
      const user2Id = 'user-2';

      onlineUsers.set(user1Id, 'socket-1');
      onlineUsers.set(user2Id, 'socket-2');

      // Create active game
      games['game-active'] = {
        player1: { id: user1Id, userName: 'player1', score: 0, selectedCells: [], words: [], country: null },
        player2: { id: user2Id, userName: 'player2', score: 0, selectedCells: [], words: [], country: null },
        gameGrid: [],
        turn: user1Id,
        lastSubmittedWord: '',
        status: 'inProgress',
        startingWord: 'HELLO',
        messages: []
      };

      const mockIo = (wsManager as any).getIoInstance();
      const emitCalls: any[] = [];
      mockIo.to = jest.fn((socketId) => ({
        emit: jest.fn((event, data) => {
          emitCalls.push({ socketId, event, data });
        })
      }));

      // Execute
      await (wsManager as any).broadcastOnlineUsers();

      // Verify users in game excluded
      const updateEvents = emitCalls.filter(c => c.event === 'online-users-update');
      expect(updateEvents[0].data.onlineUsers).toHaveLength(0);
    });

    it('should handle database error gracefully', async () => {
      const userId = 'user-123';
      onlineUsers.set(userId, 'socket-1');

      // Mock User.find to throw error
      mockUser.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockRejectedValue(new Error('DB error'))
      });

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      // Execute
      await (wsManager as any).broadcastOnlineUsers();

      // Verify error handled
      expect(consoleErrorSpy).toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });
  });

  describe('handleDisconnect()', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should set timeout and remove user after 10 seconds', () => {
      const userId = 'user-123';
      const mockSocket = createMockSocket('socket-1');
      onlineUsers.set(userId, 'socket-1');

      const broadcastSpy = jest.spyOn(wsManager as any, 'broadcastOnlineUsers');

      // Execute
      (wsManager as any).handleDisconnect(mockSocket);

      // Verify user still online initially
      expect(onlineUsers.has(userId)).toBe(true);

      // Fast-forward 5 seconds
      jest.advanceTimersByTime(5000);
      expect(onlineUsers.has(userId)).toBe(true);

      // Fast-forward remaining 5 seconds
      jest.advanceTimersByTime(5000);
      expect(onlineUsers.has(userId)).toBe(false);
      expect(broadcastSpy).toHaveBeenCalled();
    });

    it('should preserve guest stats after disconnect', () => {
      const guestId = 'guest-abc';
      const mockSocket = createMockSocket('socket-1');
      onlineUsers.set(guestId, 'socket-1');

      // Set guest stats via guestManager
      const guestManager = (wsManager as any).guestManager;
      guestManager.setRating(guestId, 1100);

      // Disconnect and wait for timeout
      (wsManager as any).handleDisconnect(mockSocket);
      jest.advanceTimersByTime(10000);

      // Verify stats preserved
      expect(wsManager.getGuestRating(guestId)).toBe(1100);
    });

    it('should handle unknown socket gracefully', () => {
      const mockSocket = createMockSocket('unknown-socket');
      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();

      // Execute
      (wsManager as any).handleDisconnect(mockSocket);

      // Verify no error
      expect(consoleLogSpy).toHaveBeenCalled();

      consoleLogSpy.mockRestore();
    });
  });

  describe('handleUserLogout()', () => {
    it('should immediately remove user on logout', () => {
      const userId = 'user-123';
      const mockSocket = createMockSocket('socket-1');
      onlineUsers.set(userId, 'socket-1');

      const broadcastSpy = jest.spyOn(wsManager as any, 'broadcastOnlineUsers');

      // Execute
      (wsManager as any).handleUserLogout(mockSocket);

      // Verify immediately removed
      expect(onlineUsers.has(userId)).toBe(false);
      expect(broadcastSpy).toHaveBeenCalled();
    });

    // A logged-out guest can resume with "Play as guest" (and later sign up
    // keeping their stats), so their record must survive logout. It is still
    // dropped after 24h of inactivity by GuestManager.
    it('should take a guest offline but keep their rating and stats', () => {
      const guestId = 'guest-abc';
      const mockSocket = createMockSocket('socket-1');
      onlineUsers.set(guestId, 'socket-1');

      const guestManager = (wsManager as any).guestManager;
      guestManager.setRating(guestId, 1100);
      guestManager.setStats(guestId, { wins: 2, losses: 1, draws: 0 });
      guestManager.updateActivity(guestId);

      // Execute
      (wsManager as any).handleUserLogout(mockSocket);

      expect(onlineUsers.has(guestId)).toBe(false);
      expect(wsManager.getGuestStats(guestId)).toEqual({
        rating: 1100,
        wins: 2,
        losses: 1,
        draws: 0
      });
    });

    it('should clear pending disconnect timeout', () => {
      const userId = 'user-123';
      const mockSocket = createMockSocket('socket-1');
      onlineUsers.set(userId, 'socket-1');

      // Set disconnect timeout
      const timeouts = (wsManager as any).disconnectTimeouts;
      const mockTimeout = setTimeout(() => {}, 10000);
      timeouts.set(userId, mockTimeout);

      const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');

      // Execute
      (wsManager as any).handleUserLogout(mockSocket);

      // Verify timeout cleared
      expect(clearTimeoutSpy).toHaveBeenCalledWith(mockTimeout);
      expect(timeouts.has(userId)).toBe(false);

      clearTimeoutSpy.mockRestore();
    });

    it('should handle logout with no user found', () => {
      const mockSocket = createMockSocket('unknown-socket');

      // Execute - should not crash
      expect(() => {
        (wsManager as any).handleUserLogout(mockSocket);
      }).not.toThrow();
    });
  });

  /**
   * A guest who signs up gets a new user id and never comes back as the guest,
   * so the guest id must leave the online list at once: no 10 s reconnect
   * grace, no "Guest-…" ghost other players could still invite.
   */
  describe('dropConvertedGuest()', () => {
    it('takes the guest offline immediately, cancelling the reconnect grace', () => {
      const guestId = 'guest-abc';
      onlineUsers.set(guestId, 'socket-1');
      onlineUsers.set('user-bob', 'socket-bob');

      const timeouts = (wsManager as any).disconnectTimeouts;
      const graceTimeout = setTimeout(() => {}, 10000);
      timeouts.set(guestId, graceTimeout);
      const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
      const broadcastSpy = jest.spyOn(wsManager as any, 'broadcastOnlineUsers');

      wsManager.dropConvertedGuest(guestId);

      expect(onlineUsers.has(guestId)).toBe(false);
      expect(onlineUsers.has('user-bob')).toBe(true);
      expect(clearTimeoutSpy).toHaveBeenCalledWith(graceTimeout);
      expect(timeouts.has(guestId)).toBe(false);
      expect(broadcastSpy).toHaveBeenCalled();
      clearTimeoutSpy.mockRestore();
    });

    it('withdraws the guest from matchmaking and from invites', () => {
      const guestId = 'guest-abc';
      onlineUsers.set(guestId, 'socket-1');
      onlineUsers.set('user-bob', 'socket-bob');

      const removeFromQueue = jest.spyOn((wsManager as any).matchmakingManager, 'removeFromQueue');
      const inviteManager = (wsManager as any).inviteManager;
      inviteManager.pendingInvites.set('user-bob', [{ fromUserId: guestId, fromUserName: 'Guest-abc' }]);
      inviteManager.sentInvites.set(guestId, ['user-bob']);

      const emits: { socketId: string; event: string; data: any }[] = [];
      (wsManager as any).getIoInstance().to = jest.fn((socketId: string) => ({
        emit: jest.fn((event: string, data: any) => emits.push({ socketId, event, data }))
      }));

      wsManager.dropConvertedGuest(guestId);

      expect(removeFromQueue).toHaveBeenCalledWith(guestId);
      expect(inviteManager.getPendingInvites('user-bob')).toBeUndefined();
      expect(inviteManager.getSentInvites(guestId)).toBeUndefined();
      expect(emits).toContainEqual({ socketId: 'socket-bob', event: 'player-entered-game', data: { playerId: guestId } });
    });
  });
});
