/**
 * WebSocketManager Security Tests (handoff 17)
 *
 * PURPOSE:
 * A client may only act as the user its token proves. The handshake refuses a
 * connection without a valid token, and every handler takes the acting player
 * from `socket.data.userId` (set by the handshake), never from an id in the
 * payload. Each case below is an attack that used to work: a spoofed id (or a
 * sender who is not a player of the game) must change nothing and reach no one.
 *
 * Events go through the real listeners `setupEvents` registers on a socket, so
 * the wiring (which handler gets the socket) is tested too.
 */

import { Server as SocketIOServer } from 'socket.io';
import { EventEmitter } from 'events';
import WebSocketManager from '../../WebSocketManager';
import User from '../../../models/User';
import { issueAccessToken } from '../../auth/tokens';

jest.mock('../../../models/User');
jest.mock('../../../models/Word');
jest.mock('../../TimerManager');
jest.mock('../../../models/Guest', () => require('../helpers/fakeGuestModel').fakeGuestModule);
jest.mock('../../../models/Game', () => require('../helpers/fakeGameModel').fakeGameModule);
import { seedGuest } from '../helpers/fakeGuestModel';
jest.mock('../../state', () => ({
  onlineUsers: new Map(),
  games: {}
}));
jest.mock('../../utils', () => ({
  getRandomWord: jest.fn().mockResolvedValue('HELLO'),
  getCountryFromRequest: jest.fn().mockReturnValue(null)
}));

import { onlineUsers, games } from '../../state';
const mockUser = User as jest.Mocked<typeof User>;

const ALICE = 'user-alice';
const BOB = 'user-bob';
const CAROL = 'user-carol';
const MALLORY = 'user-mallory'; // online, but not a player of the game
const GAME_ID = 'game-1';

type Emit = { socketId: string; event: string; data: any };
type Handler = (data?: any) => unknown;

/** A connected socket: its `data.userId` is what the handshake verified. */
function connectedSocket(userId: string) {
  const handlers = new Map<string, Handler>();
  const socket = {
    id: `socket-${userId}`,
    data: { userId },
    handshake: { headers: {}, address: '127.0.0.1', auth: {} },
    emit: jest.fn(),
    on: jest.fn((event: string, handler: Handler) => handlers.set(event, handler))
  };
  return { socket, handlers, send: async (event: string, data?: any) => handlers.get(event)!(data) };
}

function pregame() {
  const player = (id: string) => ({
    id,
    userName: id.replace('user-', ''),
    rating: 1000,
    score: 0,
    selectedCells: [],
    words: [],
    isReady: false,
    country: null
  });
  return {
    player1: player(ALICE),
    player2: player(BOB),
    gameGrid: Array.from({ length: 5 }, () => Array(5).fill('')),
    turn: ALICE,
    lastSubmittedWord: '',
    lastSubmittedCells: [],
    lastNewLetterCell: null,
    status: 'inProgress',
    startingWord: 'HELLO',
    messages: [] as any[],
    wordDefinitions: {}
  };
}

describe('WebSocketManager - Security (actor comes from the token)', () => {
  let wsManager: WebSocketManager;
  let emits: Emit[];
  let middleware: (socket: any, next: (err?: Error) => void) => void;
  let createPreGame: jest.Mock;
  let endGameByForfeit: jest.SpyInstance;

  /** Connects `userId` through the real `connection` listener. */
  function connect(userId: string) {
    const client = connectedSocket(userId);
    const io = wsManager.getIoInstance();
    const onConnection = io.of('/').listeners('connection')[0] as (socket: any) => void;
    onConnection(client.socket);
    onlineUsers.set(userId, client.socket.id);
    return client;
  }

  const sent = (event: string) => emits.filter((e) => e.event === event);

  beforeEach(() => {
    onlineUsers.clear();
    Object.keys(games).forEach((key) => delete games[key]);
    jest.clearAllMocks();

    mockUser.find = jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) });
    mockUser.findById = jest.fn((id: string) => ({
      lean: jest.fn().mockResolvedValue({ _id: id, userName: id.replace('user-', ''), rating: 1000, country: null })
    })) as any;

    const useSpy = jest.spyOn(SocketIOServer.prototype, 'use');
    const httpServer = Object.assign(new EventEmitter(), { close: jest.fn((cb?: () => void) => cb?.()) }) as any;
    wsManager = new WebSocketManager(httpServer);
    middleware = useSpy.mock.calls[0][0] as any;
    useSpy.mockRestore();

    emits = [];
    const io = wsManager.getIoInstance();
    io.to = jest.fn((socketId: string) => ({
      emit: jest.fn((event: string, data: any) => emits.push({ socketId, event, data }))
    })) as any;

    // The managers hold their own bound copy of createPreGame.
    createPreGame = jest.fn().mockResolvedValue(undefined);
    (wsManager as any).inviteManager.createPreGame = createPreGame;
    (wsManager as any).matchmakingManager.createPreGame = createPreGame;
    endGameByForfeit = jest.spyOn(wsManager as any, 'endGameByForfeit').mockResolvedValue(undefined);
  });

  afterEach((done) => {
    jest.useRealTimers();
    wsManager.stopCleanup();
    wsManager.getIoInstance().close(() => done());
  });

  describe('handshake', () => {
    const handshake = (token: unknown) => {
      const socket = { handshake: { auth: { token } }, data: {} as any };
      const next = jest.fn();
      middleware(socket, next);
      return { socket, next };
    };

    it.each([
      ['no token', undefined],
      ['a null token (the app had none)', null],
      ['a garbage token', 'not-a-jwt'],
      ['a token signed with another secret', require('jsonwebtoken').sign({ sub: ALICE, role: 'user' }, 'wrong')],
      ['a non-string token', { sub: ALICE }]
    ])('refuses a connection with %s', (_label, token) => {
      const { socket, next } = handshake(token);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'unauthorized' }));
      expect(socket.data.userId).toBeUndefined();
    });

    it('refuses an expired access token', () => {
      jest.useFakeTimers();
      const token = issueAccessToken({ sub: ALICE, role: 'user' });
      jest.setSystemTime(Date.now() + 16 * 60 * 1000); // past the 15 min lifetime

      const { next } = handshake(token);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'unauthorized' }));
    });

    it('accepts a valid user token and stamps the verified id', async () => {
      const { socket, next } = handshake(issueAccessToken({ sub: ALICE, role: 'user' }));

      // After looking up the player's game (none here).
      await new Promise((resolve) => setImmediate(resolve));
      expect(next).toHaveBeenCalledWith();
      expect(socket.data).toEqual({ userId: ALICE, guest: false });
    });

    it('accepts a valid guest token once their record is loaded', async () => {
      seedGuest('guest-abc');
      const { socket, next } = handshake(issueAccessToken({ sub: 'guest-abc', role: 'user', guest: true }));

      await new Promise((resolve) => setImmediate(resolve));
      expect(next).toHaveBeenCalledWith(undefined);
      expect(socket.data).toEqual({ userId: 'guest-abc', guest: true });
      // Loaded before any handler runs: user-connected and find-match read it synchronously.
      expect((wsManager as any).guestManager.has('guest-abc')).toBe(true);
    });

    // An ended or expired guest: the app's refresh is refused too, and it starts a new guest.
    it('refuses a guest token whose record is gone', async () => {
      const { next } = handshake(issueAccessToken({ sub: 'guest-ended', role: 'user', guest: true }));

      await new Promise((resolve) => setImmediate(resolve));
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'unauthorized' }));
    });
  });

  // Regression (found by the Artillery match test, 2026-12-25): user-connected
  // awaited the guest's record before putting them online, so a find-match
  // sent right behind it paired a player who wasn't online yet and their
  // pre-game went nowhere. A client may send events back to back; each must see
  // the effects of the ones before it. Hence no await between the sends here,
  // and no pre-filled onlineUsers: the real handshake and listeners do it all.
  describe('events sent back to back', () => {
    it('user-connected then find-match at once: both guests are online when they are paired', async () => {
      const paired: Array<{ ids: string[]; online: Array<string | undefined> }> = [];
      (wsManager as any).matchmakingManager.createPreGame = jest.fn(async (p1: string, p2: string) => {
        paired.push({ ids: [p1, p2], online: [onlineUsers.get(p1), onlineUsers.get(p2)] });
      });
      const onConnection = wsManager.getIoInstance().of('/').listeners('connection')[0] as (socket: any) => void;

      const clients = [];
      for (const guestId of ['guest-one', 'guest-two']) {
        seedGuest(guestId);
        const client = connectedSocket(guestId);
        client.socket.handshake.auth = { token: issueAccessToken({ sub: guestId, role: 'user', guest: true }) };
        // The real handshake: verifies the token and loads the guest's record.
        await new Promise<void>((resolve, reject) =>
          middleware(client.socket, (err) => (err ? reject(err) : resolve()))
        );
        onConnection(client.socket);
        clients.push(client);
      }

      const sends = clients.flatMap((client) => [client.send('user-connected'), client.send('find-match', {})]);
      await Promise.all(sends);

      expect(paired).toEqual([
        { ids: ['guest-one', 'guest-two'], online: ['socket-guest-one', 'socket-guest-two'] }
      ]);
    });
  });

  describe('debug-fill-grid', () => {
    it('is not an event the server listens to', () => {
      const alice = connect(ALICE);

      expect(alice.handlers.has('debug-fill-grid')).toBe(false);
      // Sanity check: the real events are registered on the same socket.
      expect(alice.handlers.has('quit-game')).toBe(true);
    });
  });

  describe('quit-game', () => {
    beforeEach(() => {
      games[GAME_ID] = pregame();
      games[GAME_ID].player1.isReady = true;
      games[GAME_ID].player2.isReady = true;
    });

    it("cannot make the opponent forfeit (the losing player's attack)", async () => {
      const alice = connect(ALICE);
      connect(BOB);

      await alice.send('quit-game', { gameId: GAME_ID, playerId: BOB });

      expect(endGameByForfeit).not.toHaveBeenCalled();
      expect(games[GAME_ID]).toBeDefined();
    });

    it('cannot make a player forfeit through the legacy userId field either', async () => {
      const alice = connect(ALICE);

      await alice.send('quit-game', { gameId: GAME_ID, userId: BOB });

      expect(endGameByForfeit).not.toHaveBeenCalled();
    });

    it('cannot end a game the sender is not playing', async () => {
      const mallory = connect(MALLORY);

      await mallory.send('quit-game', { gameId: GAME_ID, playerId: MALLORY });
      await mallory.send('quit-game', { gameId: GAME_ID });

      expect(endGameByForfeit).not.toHaveBeenCalled();
      expect(games[GAME_ID]).toBeDefined();
    });

    it('lets a player quit their own game, with or without their id in the payload', async () => {
      await connect(ALICE).send('quit-game', { gameId: GAME_ID, playerId: ALICE });
      await connect(BOB).send('quit-game', { gameId: GAME_ID });

      expect(endGameByForfeit).toHaveBeenNthCalledWith(1, GAME_ID, ALICE, expect.any(String), expect.any(String));
      expect(endGameByForfeit).toHaveBeenNthCalledWith(2, GAME_ID, BOB, expect.any(String), expect.any(String));
    });
  });

  describe('cancel-pre-game', () => {
    beforeEach(() => {
      games[GAME_ID] = pregame();
    });

    it("cannot cancel someone else's pre-game", async () => {
      connect(ALICE);
      connect(BOB);

      await connect(MALLORY).send('cancel-pre-game', { gameId: GAME_ID });

      expect(games[GAME_ID]).toBeDefined();
      expect(sent('pre-game-cancelled')).toEqual([]);
    });

    it('cannot cancel a game that has started (escaping a loss without a rating change)', async () => {
      games[GAME_ID].player1.isReady = true;
      games[GAME_ID].player2.isReady = true;

      await connect(ALICE).send('cancel-pre-game', { gameId: GAME_ID });

      expect(games[GAME_ID]).toBeDefined();
      expect(sent('pre-game-cancelled')).toEqual([]);
    });

    it('lets a player cancel their own pre-game', async () => {
      connect(BOB);
      await connect(ALICE).send('cancel-pre-game', { gameId: GAME_ID });

      expect(games[GAME_ID]).toBeUndefined();
      expect(sent('pre-game-cancelled').map((e) => e.socketId).sort()).toEqual([`socket-${ALICE}`, `socket-${BOB}`]);
    });
  });

  describe('player-ready', () => {
    beforeEach(() => {
      games[GAME_ID] = pregame();
    });

    it('cannot mark the opponent ready', async () => {
      const alice = connect(ALICE);
      connect(BOB);

      await alice.send('player-ready', { gameId: GAME_ID, playerId: BOB });

      expect(games[GAME_ID].player1.isReady).toBe(false);
      expect(games[GAME_ID].player2.isReady).toBe(false);
      expect(emits).toEqual([]);
    });

    it('cannot ready up in a game the sender is not playing', async () => {
      connect(ALICE);
      connect(BOB);

      await connect(MALLORY).send('player-ready', { gameId: GAME_ID, playerId: MALLORY });

      expect(games[GAME_ID].player1.isReady).toBe(false);
      expect(games[GAME_ID].player2.isReady).toBe(false);
      expect(emits).toEqual([]);
    });

    it('marks the sender ready and tells the opponent', async () => {
      connect(BOB);

      await connect(ALICE).send('player-ready', { gameId: GAME_ID });

      expect(games[GAME_ID].player1.isReady).toBe(true);
      expect(games[GAME_ID].player2.isReady).toBe(false);
      expect(sent('opponent-ready')).toEqual([{ socketId: `socket-${BOB}`, event: 'opponent-ready', data: undefined }]);
    });
  });

  describe('send-chat-message', () => {
    beforeEach(() => {
      games[GAME_ID] = pregame();
    });

    it('cannot post as the opponent', async () => {
      const alice = connect(ALICE);
      connect(BOB);

      await alice.send('send-chat-message', { gameId: GAME_ID, senderId: BOB, message: 'I resign' });

      expect(games[GAME_ID].messages).toEqual([]);
      expect(sent('receive-chat-message')).toEqual([]);
    });

    it("cannot post in a game the sender is not playing", async () => {
      connect(ALICE);
      connect(BOB);

      await connect(MALLORY).send('send-chat-message', { gameId: GAME_ID, senderId: MALLORY, message: 'hi' });

      expect(games[GAME_ID].messages).toEqual([]);
      expect(sent('receive-chat-message')).toEqual([]);
    });

    it('posts as the sender when the payload names nobody', async () => {
      connect(BOB);

      await connect(ALICE).send('send-chat-message', { gameId: GAME_ID, message: 'good luck' });

      expect(games[GAME_ID].messages).toEqual([expect.objectContaining({ senderId: ALICE, message: 'good luck' })]);
    });
  });

  describe('find-match / cancel-find-match', () => {
    it('cannot put another user in the queue', async () => {
      connect(BOB);

      await connect(ALICE).send('find-match', { userId: BOB });

      expect(wsManager.getMatchmakingQueue()).toEqual([]);
    });

    it('cannot take another user out of the queue', async () => {
      await connect(BOB).send('find-match', {});
      expect(wsManager.getMatchmakingQueue()).toEqual([BOB]);

      await connect(ALICE).send('cancel-find-match', { userId: BOB });

      expect(wsManager.getMatchmakingQueue()).toEqual([BOB]);
    });

    it('queues the sender, and lets them leave', async () => {
      const alice = connect(ALICE);

      await alice.send('find-match', { userId: ALICE });
      expect(wsManager.getMatchmakingQueue()).toEqual([ALICE]);

      await alice.send('cancel-find-match', {});
      expect(wsManager.getMatchmakingQueue()).toEqual([]);
    });
  });

  describe('invites', () => {
    const pendingFor = (userId: string) => (wsManager as any).inviteManager.getPendingInvites(userId);

    it("cannot send an invite in someone else's name", async () => {
      connect(BOB);
      connect(CAROL);

      await connect(ALICE).send('send-invite', { fromUserId: BOB, toUserId: CAROL });

      expect(sent('receive-invite')).toEqual([]);
      expect(pendingFor(CAROL)).toBeUndefined();
    });

    it("cannot cancel someone else's invite", async () => {
      const bob = connect(BOB);
      connect(CAROL);
      await bob.send('send-invite', { toUserId: CAROL });
      expect(pendingFor(CAROL)).toEqual([expect.objectContaining({ fromUserId: BOB })]);

      await connect(ALICE).send('cancel-invite', { fromUserId: BOB, toUserId: CAROL });

      expect(pendingFor(CAROL)).toEqual([expect.objectContaining({ fromUserId: BOB })]);
      expect(sent('invite-cancelled')).toEqual([]);
    });

    it('cannot accept an invite addressed to someone else', async () => {
      const bob = connect(BOB);
      connect(CAROL);
      await bob.send('send-invite', { toUserId: CAROL });
      const mallory = connect(MALLORY);

      await mallory.send('accept-invite', { fromUserId: BOB, toUserId: CAROL });
      await mallory.send('accept-invite', { fromUserId: BOB });

      expect(createPreGame).not.toHaveBeenCalled();
      expect(pendingFor(CAROL)).toEqual([expect.objectContaining({ fromUserId: BOB })]);
      expect(mallory.socket.emit).toHaveBeenCalledWith('accept-invite-failure', expect.anything());
    });

    it('lets the recipient accept, which starts a pre-game for the two of them', async () => {
      const bob = connect(BOB);
      const carol = connect(CAROL);
      await bob.send('send-invite', { fromUserId: BOB, toUserId: CAROL });

      await carol.send('accept-invite', { fromUserId: BOB });

      expect(createPreGame).toHaveBeenCalledWith(BOB, CAROL);
    });
  });
});
