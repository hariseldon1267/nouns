/**
 * Running games survive a deploy (handoff 19)
 *
 * PURPOSE:
 * A deploy starts a new instance and stops the old one, which used to wipe
 * every running game. Now each game is saved to MongoDB on every change
 * (GameStore, a write-through cache over the Game model), the new instance
 * loads it when a player comes back (handshake, GET /api/getCurrentGameState,
 * any game event), its turn clock is rebuilt from the stored `turnEndsAt`, and
 * a clean shutdown saves every game and lets go of it. Ended games are deleted
 * at once.
 *
 * "The database" is the in-memory fake Game model (helpers/fakeGameModel.ts),
 * which deep-copies documents, so a game is only "stored" once it was saved.
 * "A new instance" is a game removed from the in-memory `games` object.
 */

import { Server as SocketIOServer } from 'socket.io';
import { EventEmitter } from 'events';
import WebSocketManager, { MISSED_TURN_PLACEHOLDER, RESULT_KEPT_MS } from '../../WebSocketManager';
import Word from '../../../models/Word';
import { issueAccessToken } from '../../auth/tokens';
import { installShutdown } from '../../shutdown';

jest.mock('../../../models/User');
jest.mock('../../../models/Word');
jest.mock('../../TimerManager');
jest.mock('../../../models/Guest', () => require('../helpers/fakeGuestModel').fakeGuestModule);
jest.mock('../../../models/Game', () => require('../helpers/fakeGameModel').fakeGameModule);
import { seedGuest, clearGuests, storedGuest } from '../helpers/fakeGuestModel';
import { seedStoredGame, storedGame, storedGameIds, clearStoredGames, fakeGame } from '../helpers/fakeGameModel';
jest.mock('../../state', () => ({
  onlineUsers: new Map(),
  games: {}
}));
jest.mock('../../utils', () => ({
  getRandomWord: jest.fn().mockResolvedValue('HELLO'),
  getCountryFromRequest: jest.fn().mockReturnValue(null)
}));

import { onlineUsers, games } from '../../state';
const mockWord = Word as jest.Mocked<typeof Word>;

const ALICE = 'guest-alice';
const BOB = 'guest-bob';
const GAME_ID = 'game-1';
const TURN_MS = 90_000;

type Emit = { to: string; event: string; data: any };
type Handler = (data?: any) => unknown;

// A move that is valid on the HELLO board: L(2,3) O(2,4) + new W at (3,4).
const LOW = {
  word: 'LOW',
  selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }, { row: 3, column: 4 }],
  newLetterCell: { row: 3, column: 4 }
};
const gridWithLow = () => {
  const grid = Array.from({ length: 5 }, () => Array(5).fill(''));
  grid[2] = 'HELLO'.split('');
  grid[3][4] = 'W';
  return grid;
};

/** A game as the old instance saved it: both players ready, Alice to move. */
function runningGame(fields: Record<string, any> = {}) {
  const player = (id: string) => ({
    id,
    userName: id.replace('guest-', ''),
    rating: 1000,
    score: 0,
    selectedCells: [],
    words: [] as string[],
    isReady: true,
    country: null
  });
  const grid = Array.from({ length: 5 }, () => Array(5).fill(''));
  grid[2] = 'HELLO'.split('');
  return {
    player1: player(ALICE),
    player2: player(BOB),
    gameGrid: grid,
    turn: ALICE,
    lastSubmittedWord: '',
    lastSubmittedCells: [],
    lastNewLetterCell: null,
    status: 'inProgress',
    startingWord: 'HELLO',
    messages: [] as any[],
    wordDefinitions: {},
    turnEndsAt: Date.now() + 60_000,
    ...fields
  };
}

describe('Running games survive a deploy', () => {
  let wsManager: WebSocketManager;
  let middleware: (socket: any, next: (err?: Error) => void) => void;
  let httpServer: any;
  let emits: Emit[];
  let timers: { startTimer: jest.Mock; resetTimer: jest.Mock; clearTimer: jest.Mock };

  const sent = (event: string) => emits.filter((e) => e.event === event);
  // Lets queued saves and deletes run.
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
  };

  /** A socket that went through the real handshake and `connection` listener. */
  async function connect(userId: string) {
    const handlers = new Map<string, Handler>();
    const socket = {
      id: `socket-${userId}`,
      data: {} as any,
      handshake: { headers: {}, address: '127.0.0.1', auth: { token: issueAccessToken({ sub: userId, role: 'user', guest: true }) } },
      emit: jest.fn((event: string, data: any) => emits.push({ to: userId, event, data })),
      on: jest.fn((event: string, handler: Handler) => handlers.set(event, handler))
    };
    await new Promise<void>((resolve, reject) => middleware(socket, (err) => (err ? reject(err) : resolve())));
    const onConnection = wsManager.getIoInstance().of('/').listeners('connection')[0] as (socket: any) => void;
    onConnection(socket);
    return { socket, send: (event: string, data?: any) => handlers.get(event)!(data) };
  }

  /** Both players connected and online, as after a reconnect. */
  async function bothOnline() {
    const alice = await connect(ALICE);
    const bob = await connect(BOB);
    await alice.send('user-connected');
    await bob.send('user-connected');
    return { alice, bob };
  }

  beforeEach(() => {
    onlineUsers.clear();
    Object.keys(games).forEach((key) => delete games[key]);
    clearStoredGames();
    clearGuests();
    jest.clearAllMocks();
    seedGuest(ALICE);
    seedGuest(BOB);

    const useSpy = jest.spyOn(SocketIOServer.prototype, 'use');
    httpServer = Object.assign(new EventEmitter(), { close: jest.fn((cb?: () => void) => cb?.()) });
    wsManager = new WebSocketManager(httpServer);
    middleware = useSpy.mock.calls[0][0] as any;
    useSpy.mockRestore();

    emits = [];
    (wsManager.getIoInstance() as any).to = jest.fn((socketId: string) => ({
      emit: jest.fn((event: string, data: any) => emits.push({ to: socketId.replace('socket-', ''), event, data }))
    }));
    timers = (wsManager as any).timerManager;
    mockWord.findOne = jest.fn().mockResolvedValue({ word: 'low', description: 'not high' }) as any;
  });

  afterEach((done) => {
    jest.useRealTimers();
    wsManager.stopCleanup();
    wsManager.getIoInstance().close(() => done());
  });

  describe('every change is saved', () => {
    it('saves the pre-game when an invite is accepted', async () => {
      await bothOnline();

      await (wsManager as any).createPreGame(ALICE, BOB);
      await settle();

      const [gameId] = Object.keys(games);
      const stored = storedGame(gameId)!;
      expect(stored.player1.id).toBe(ALICE);
      expect(stored.player2.id).toBe(BOB);
      expect(stored.player1.isReady || stored.player2.isReady).toBeFalsy();
      expect(stored.startingWord).toBe('HELLO');
      expect(stored.ratingChanges).toBeDefined();
      expect(stored.turnEndsAt).toBeNull();
    });

    it('saves readiness, and the turn clock once both are ready', async () => {
      const { alice, bob } = await bothOnline();
      await (wsManager as any).createPreGame(ALICE, BOB);
      const [gameId] = Object.keys(games);

      await alice.send('player-ready', { gameId });
      await settle();
      expect(storedGame(gameId)!.player1.isReady).toBe(true);
      expect(storedGame(gameId)!.turnEndsAt).toBeNull();

      const before = Date.now();
      await bob.send('player-ready', { gameId });
      await settle();
      expect(storedGame(gameId)!.player2.isReady).toBe(true);
      expect(storedGame(gameId)!.turnEndsAt).toBeGreaterThanOrEqual(before + TURN_MS);
    });

    it('saves each move with the board, score, turn and a fresh turn clock', async () => {
      games[GAME_ID] = runningGame();
      const { alice } = await bothOnline();

      await alice.send('submit-word', { gameId: GAME_ID, ...LOW });
      await settle();

      const stored = storedGame(GAME_ID)!;
      expect(stored.gameGrid).toEqual(gridWithLow());
      expect(stored.player1).toMatchObject({ score: 3, words: ['LOW'] });
      expect(stored.turn).toBe(BOB);
      expect(stored.wordDefinitions).toEqual({ low: 'not high' });
      expect(stored.turnEndsAt).toBeGreaterThan(Date.now() + TURN_MS - 1000);
    });

    it('saves an expired turn', async () => {
      games[GAME_ID] = runningGame();
      await bothOnline();

      await wsManager.forceTurnExpiry(GAME_ID);
      await settle();

      expect(storedGame(GAME_ID)!.player1.words).toEqual([MISSED_TURN_PLACEHOLDER]);
      expect(storedGame(GAME_ID)!.turn).toBe(BOB);
    });

    it('saves chat messages', async () => {
      games[GAME_ID] = runningGame();
      const { bob } = await bothOnline();

      await bob.send('send-chat-message', { gameId: GAME_ID, message: 'good luck' });
      await settle();

      expect(storedGame(GAME_ID)!.messages).toEqual([
        expect.objectContaining({ senderId: BOB, senderName: 'bob', message: 'good luck' })
      ]);
    });

    it('pushes the safety-net expiry a day ahead on every save', async () => {
      games[GAME_ID] = runningGame();
      const { bob } = await bothOnline();

      await bob.send('send-chat-message', { gameId: GAME_ID, message: 'hi' });
      await settle();

      const expiresIn = storedGame(GAME_ID)!.expiresAt.getTime() - Date.now();
      expect(expiresIn).toBeGreaterThan(23 * 60 * 60 * 1000);
      expect(expiresIn).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
    });
  });

  describe('an ended game is deleted at once', () => {
    beforeEach(() => {
      seedStoredGame(GAME_ID, runningGame());
      games[GAME_ID] = runningGame();
    });

    it('on a quit', async () => {
      const { alice } = await bothOnline();

      await alice.send('quit-game', { gameId: GAME_ID });
      await settle();

      expect(games[GAME_ID]).toBeUndefined();
      expect(storedGame(GAME_ID)).toBeUndefined();
    });

    it('on a full board', async () => {
      // One empty cell left; LOW fills it.
      games[GAME_ID].gameGrid = gridWithLow().map((row) => row.map((cell) => cell || 'X'));
      games[GAME_ID].gameGrid[3][4] = '';
      const { alice } = await bothOnline();

      await alice.send('submit-word', { gameId: GAME_ID, ...LOW });
      await settle();

      expect(sent('game-ended')).toHaveLength(2);
      expect(storedGame(GAME_ID)).toBeUndefined();
    });

    it('on a forfeit by missed turns', async () => {
      games[GAME_ID].player1.words = [MISSED_TURN_PLACEHOLDER];
      await bothOnline();

      await wsManager.forceTurnExpiry(GAME_ID);
      await settle();

      expect(sent('game-ended')).toHaveLength(2);
      expect(storedGame(GAME_ID)).toBeUndefined();
    });

    it('on a cancelled pre-game', async () => {
      games[GAME_ID].player1.isReady = false;
      games[GAME_ID].player2.isReady = false;
      const { bob } = await bothOnline();

      await bob.send('cancel-pre-game', { gameId: GAME_ID });
      await settle();

      expect(storedGame(GAME_ID)).toBeUndefined();
    });
  });

  describe('a game this instance does not hold is loaded from the database', () => {
    it('in the handshake: user-connected sends the stored board and the time left', async () => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setImmediate', 'nextTick'] });
      seedStoredGame(GAME_ID, runningGame({ turnEndsAt: 1_000_000 + 40_000, gameGrid: gridWithLow(), turn: BOB }));

      const bob = await connect(BOB);
      expect(games[GAME_ID]).toBeDefined(); // loaded before the connection was accepted
      await bob.send('user-connected');

      const [update] = sent('game-state-update');
      expect(update).toMatchObject({ to: BOB, data: { gameGrid: gridWithLow(), turn: BOB } });
      expect(sent('timer-start')).toEqual([{ to: BOB, event: 'timer-start', data: { duration: 40_000 } }]);
      // The turn clock runs on for the time left, not a fresh 90 s.
      expect(timers.startTimer).toHaveBeenCalledWith(GAME_ID, 40_000, expect.any(Function));
    });

    it('for GET /api/getCurrentGameState', async () => {
      seedStoredGame(GAME_ID, runningGame());

      const entry = await wsManager.loadGameForPlayer(ALICE);

      expect(entry?.[0]).toBe(GAME_ID);
      expect(games[GAME_ID]).toBeDefined();
    });

    it('in a game handler, before it would give up with "game not found"', async () => {
      const { alice } = await bothOnline();
      seedStoredGame(GAME_ID, runningGame()); // saved by the old instance after this one's handshake

      await alice.send('submit-word', { gameId: GAME_ID, ...LOW });
      await settle();

      expect(sent('submit-word-failure')).toEqual([]);
      expect(games[GAME_ID].player1.words).toEqual(['LOW']);
      expect(storedGame(GAME_ID)!.player1.words).toEqual(['LOW']);
    });

    it('loads a game once when both players come back at the same time', async () => {
      seedStoredGame(GAME_ID, runningGame());

      await Promise.all([connect(ALICE), connect(BOB), wsManager.loadGameForPlayer(ALICE)]);

      expect(timers.startTimer).toHaveBeenCalledTimes(1);
    });

    it('a pre-game comes back without a turn clock', async () => {
      seedStoredGame(GAME_ID, runningGame({ turnEndsAt: null, player1: { ...runningGame().player1, isReady: false } }));

      await connect(ALICE);

      expect(games[GAME_ID]).toBeDefined();
      expect(timers.startTimer).not.toHaveBeenCalled();
    });

    it("refuses a stored game the sender doesn't play", async () => {
      seedGuest('guest-mallory');
      seedStoredGame(GAME_ID, runningGame());
      const mallory = await connect('guest-mallory');

      await mallory.send('quit-game', { gameId: GAME_ID });
      await settle();

      expect(sent('game-ended')).toEqual([]);
      expect(storedGame(GAME_ID)).toBeDefined();
    });
  });

  describe('turns that ran out while no instance held the game', () => {
    it('are applied on load, the next turn starting when the last one ran out', async () => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setImmediate', 'nextTick'] });
      // Alice's turn ran out 30 s ago.
      seedStoredGame(GAME_ID, runningGame({ turnEndsAt: 1_000_000 - 30_000 }));

      await connect(BOB);
      await settle();

      expect(games[GAME_ID].player1.words).toEqual([MISSED_TURN_PLACEHOLDER]);
      expect(games[GAME_ID].turn).toBe(BOB);
      expect(games[GAME_ID].turnEndsAt).toBe(1_000_000 - 30_000 + TURN_MS);
      expect(timers.startTimer).toHaveBeenLastCalledWith(GAME_ID, TURN_MS - 30_000, expect.any(Function));
      expect(storedGame(GAME_ID)!.turn).toBe(BOB);
    });

    it('can forfeit the game: missed turns are not skipped', async () => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setImmediate', 'nextTick'] });
      // Alice missed one turn already, and her current one ran out too.
      seedStoredGame(
        GAME_ID,
        runningGame({ turnEndsAt: 1_000_000 - 1000, player1: { ...runningGame().player1, words: [MISSED_TURN_PLACEHOLDER] } })
      );

      await connect(BOB);
      await settle();

      expect(games[GAME_ID]).toBeUndefined();
      expect(storedGame(GAME_ID)).toBeUndefined();
      expect(storedGuest(BOB)!.wins).toBe(1);
      expect(storedGuest(ALICE)!.losses).toBe(1);
    });

    it('several turns in a row: each player misses one, then the game goes on', async () => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setImmediate', 'nextTick'] });
      // Alice's turn ran out 100 s ago, so Bob's did too, 10 s ago.
      seedStoredGame(GAME_ID, runningGame({ turnEndsAt: 1_000_000 - 100_000 }));

      await connect(ALICE);
      await settle();

      expect(games[GAME_ID].player1.words).toEqual([MISSED_TURN_PLACEHOLDER]);
      expect(games[GAME_ID].player2.words).toEqual([MISSED_TURN_PLACEHOLDER]);
      expect(games[GAME_ID].turn).toBe(ALICE);
      expect(timers.startTimer).toHaveBeenLastCalledWith(GAME_ID, TURN_MS - 10_000, expect.any(Function));
    });
  });

  // Lesson from handoff 18: the app sends its next event right behind
  // user-connected. Through the real handshake and listeners, no await between
  // the sends.
  describe('events sent back to back after a deploy', () => {
    it('user-connected then submit-word at once: the move lands on the stored game', async () => {
      seedStoredGame(GAME_ID, runningGame());
      const bob = await connect(BOB);
      const alice = await connect(ALICE);

      await Promise.all([
        bob.send('user-connected'),
        alice.send('user-connected'),
        alice.send('submit-word', { gameId: GAME_ID, ...LOW })
      ]);
      await settle();

      expect(sent('submit-word-failure')).toEqual([]);
      expect(storedGame(GAME_ID)!.player1.words).toEqual(['LOW']);
      expect(sent('game-state-update').filter((e) => e.data.turn === BOB).map((e) => e.to).sort()).toEqual([ALICE, BOB]);
    });

    // Found by the e2e restart spec (2026-12-26): Socket.io sends the events it
    // buffered while disconnected *before* its `connect` event, so a move made
    // during the restart arrives ahead of user-connected. submit-word checked
    // the turn by the socket id in onlineUsers, not registered yet, and dropped
    // the move without a word. The same happened after any network blip.
    it('a move buffered while disconnected arrives before user-connected: it still counts', async () => {
      games[GAME_ID] = runningGame();
      const alice = await connect(ALICE);

      await Promise.all([alice.send('submit-word', { gameId: GAME_ID, ...LOW }), alice.send('user-connected')]);
      await settle();

      expect(games[GAME_ID].player1.words).toEqual(['LOW']);
      expect(games[GAME_ID].turn).toBe(BOB);
      // user-connected right behind it sends the board with the move on it.
      const updates = sent('game-state-update').filter((e) => e.to === ALICE);
      expect(updates[updates.length - 1].data.player1.words).toEqual(['LOW']);
    });

    it('player-ready then submit-word at once: the move sees the game started', async () => {
      games[GAME_ID] = runningGame({ turnEndsAt: null });
      games[GAME_ID].player1.isReady = false;
      const { alice } = await bothOnline();

      await Promise.all([alice.send('player-ready', { gameId: GAME_ID }), alice.send('submit-word', { gameId: GAME_ID, ...LOW })]);

      expect(sent('game-start')).toHaveLength(2);
      expect(games[GAME_ID].player1.words).toEqual(['LOW']);
    });
  });

  // A player whose socket is reconnecting isn't registered under the new
  // socket yet, so a game-ended sent meanwhile reached nobody and the app kept
  // showing a game that was over. The result is kept and sent again on
  // user-connected.
  describe('a result missed while reconnecting is sent again', () => {
    const fullBoardButOne = () => {
      const grid = gridWithLow().map((row) => row.map((cell) => cell || 'X'));
      grid[3][4] = '';
      return grid;
    };

    it('a move that ends the game before both players re-registered: both get their result', async () => {
      games[GAME_ID] = runningGame({ gameGrid: fullBoardButOne() });
      const alice = await connect(ALICE);
      const bob = await connect(BOB);

      // Alice's buffered move arrives first, ahead of both user-connected.
      await alice.send('submit-word', { gameId: GAME_ID, ...LOW });
      await settle();
      expect(sent('game-ended')).toEqual([]); // nobody registered yet
      await alice.send('user-connected');
      await bob.send('user-connected');

      expect(sent('game-ended')).toEqual([
        { to: ALICE, event: 'game-ended', data: expect.objectContaining({ gameId: GAME_ID, result: 'win' }) },
        { to: BOB, event: 'game-ended', data: expect.objectContaining({ gameId: GAME_ID, result: 'lose' }) }
      ]);
    });

    it('a forfeit applied while the game was loaded in the handshake reaches the player', async () => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setImmediate', 'nextTick'] });
      seedStoredGame(
        GAME_ID,
        runningGame({ turnEndsAt: 1_000_000 - 1000, player1: { ...runningGame().player1, words: [MISSED_TURN_PLACEHOLDER] } })
      );

      const bob = await connect(BOB);
      await settle();
      await bob.send('user-connected');

      expect(sent('game-ended')).toEqual([
        { to: BOB, event: 'game-ended', data: { gameId: GAME_ID, result: 'win', ratingChange: expect.any(Number), reason: 'Opponent missed 2 turns' } }
      ]);
    });

    it('is sent again once, and not to a player who is in a new game', async () => {
      games[GAME_ID] = runningGame();
      const { alice, bob } = await bothOnline();
      await alice.send('quit-game', { gameId: GAME_ID });
      await settle();
      emits = [];

      await alice.send('user-connected'); // a reconnect: gets it again
      await alice.send('user-connected'); // and not twice
      expect(sent('game-ended').map((e) => e.to)).toEqual([ALICE]);

      await (wsManager as any).createPreGame(ALICE, BOB); // a new game
      emits = [];
      await bob.send('user-connected');
      expect(sent('game-ended')).toEqual([]);
    });

    it('is forgotten after a while', async () => {
      jest.useFakeTimers({ now: 1_000_000, doNotFake: ['setImmediate', 'nextTick'] });
      games[GAME_ID] = runningGame();
      const { alice } = await bothOnline();
      await alice.send('quit-game', { gameId: GAME_ID });
      await settle();
      jest.setSystemTime(1_000_000 + RESULT_KEPT_MS + 1);
      // Kept results are pruned when the next one is stored.
      games['game-2'] = runningGame({ player1: { ...runningGame().player1, id: 'guest-c' } });
      seedGuest('guest-c');
      await (wsManager as any).endGameByForfeit('game-2', 'guest-c', 'x', 'y');
      emits = [];

      await alice.send('user-connected');

      expect(sent('game-ended')).toEqual([]);
    });
  });

  describe('shutdown', () => {
    it('saves every running game, lets go of it and closes the sockets; nothing ends', async () => {
      games[GAME_ID] = runningGame();
      games['game-2'] = runningGame({ player1: { ...runningGame().player1, id: 'guest-c' }, player2: { ...runningGame().player2, id: 'guest-d' } });
      await bothOnline();
      const close = jest.spyOn(wsManager.getIoInstance(), 'close');

      await wsManager.shutdown();

      expect(storedGameIds().sort()).toEqual([GAME_ID, 'game-2']);
      expect(Object.keys(games)).toEqual([]);
      expect(timers.clearTimer).toHaveBeenCalledWith(GAME_ID);
      expect(timers.clearTimer).toHaveBeenCalledWith('game-2');
      expect(sent('game-ended')).toEqual([]);
      expect(httpServer.close).toHaveBeenCalled();
      expect(close).toHaveBeenCalled();
    });

    it('keeps the stored turn clock, so the next instance gives the same time left', async () => {
      const turnEndsAt = Date.now() + 33_000;
      games[GAME_ID] = runningGame({ turnEndsAt });

      await wsManager.shutdown();

      expect(storedGame(GAME_ID)!.turnEndsAt).toBe(turnEndsAt);
    });

    it('waits for saves still in flight', async () => {
      games[GAME_ID] = runningGame();
      const { bob } = await bothOnline();
      let release!: () => void;
      fakeGame.replaceOne.mockImplementationOnce(
        (filter: any, doc: any) =>
          new Promise<void>((resolve) => {
            release = () => {
              seedStoredGame(filter._id, doc);
              resolve();
            };
          })
      );
      await bob.send('send-chat-message', { gameId: GAME_ID, message: 'slow' });

      const done = wsManager.shutdown();
      await settle();
      expect(Object.keys(games)).toEqual([GAME_ID]); // still waiting
      release();
      await done;

      expect(storedGame(GAME_ID)!.messages).toHaveLength(1);
      expect(Object.keys(games)).toEqual([]);
    });

    it('drops game events that arrive meanwhile, and loads nothing back', async () => {
      seedStoredGame(GAME_ID, runningGame());
      const alice = await connect(ALICE); // loads it
      await wsManager.shutdown();
      fakeGame.findOne.mockClear();

      await alice.send('submit-word', { gameId: GAME_ID, ...LOW });
      await alice.send('send-chat-message', { gameId: GAME_ID, message: 'hi' });
      await (wsManager as any).createPreGame(ALICE, BOB);
      await settle();

      expect(games).toEqual({});
      expect(fakeGame.findOne).not.toHaveBeenCalled();
      expect(storedGame(GAME_ID)!.player1.words).toEqual([]);
    });
  });

  describe('releaseGame (the e2e harness: one game, the way shutdown does it)', () => {
    it('stops its timer, saves it and drops it from memory; the rest keep going', async () => {
      games[GAME_ID] = runningGame();
      games['game-2'] = runningGame();

      await wsManager.releaseGame(GAME_ID);

      expect(timers.clearTimer).toHaveBeenCalledWith(GAME_ID);
      expect(storedGame(GAME_ID)).toBeDefined();
      expect(games[GAME_ID]).toBeUndefined();
      expect(games['game-2']).toBeDefined();
    });
  });

  it('the Game schema declares the TTL index and the player lookups', () => {
    const RealGame = jest.requireActual('../../../models/Game').default;
    const indexes = RealGame.schema.indexes();

    expect(indexes).toContainEqual([{ expiresAt: 1 }, expect.objectContaining({ expireAfterSeconds: 0 })]);
    expect(indexes).toContainEqual([{ 'player1.id': 1 }, expect.anything()]);
    expect(indexes).toContainEqual([{ 'player2.id': 1 }, expect.anything()]);
  });
});

describe('installShutdown (signal wiring)', () => {
  function wire(stop: () => Promise<void>, limitMs = 1000) {
    const handlers: Record<string, () => Promise<void> | void> = {};
    const exit = jest.fn();
    installShutdown(stop, { limitMs, exit, on: (signal, handler) => (handlers[signal] = handler) });
    return { handlers, exit };
  }

  it('runs the shutdown once on SIGTERM or SIGINT, then exits 0', async () => {
    const stop = jest.fn().mockResolvedValue(undefined);
    const { handlers, exit } = wire(stop);

    await handlers.SIGTERM();
    await handlers.SIGINT();

    expect(stop).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('exits 1 when the shutdown fails', async () => {
    const { handlers, exit } = wire(jest.fn().mockRejectedValue(new Error('db gone')));

    await handlers.SIGTERM();

    expect(exit).toHaveBeenCalledWith(1);
  });

  it('exits 1 when the shutdown takes longer than the limit', async () => {
    jest.useFakeTimers();
    const { handlers, exit } = wire(() => new Promise(() => {}), 1000);

    void handlers.SIGTERM();
    jest.advanceTimersByTime(1000);

    expect(exit).toHaveBeenCalledWith(1);
    jest.useRealTimers();
  });
});
