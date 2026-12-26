/**
 * Server → client contract tests
 *
 * PURPOSE:
 * The app types its socket handlers and REST reads with the schemas in
 * src/contracts/payloads.ts. These tests drive the real WebSocketManager
 * handlers through a whole game (lobby, pre-game, reconnect, moves, chat, a
 * missed turn, both ways a game can end, a rematch offer) and check every payload the server
 * emits against its schema.
 *
 * WHY THESE TESTS MATTER:
 * The other backend tests mock the client away, so a renamed or dropped field
 * passes them all and only shows up in the app. Here it fails: the schemas are
 * strict, so an extra field (an email, server-only state) fails too.
 *
 * An event emitted here that has no schema fails the run (see SCHEMAS), so a new
 * event can't skip the contract without someone deciding it on purpose.
 */

import { EventEmitter } from 'events';
import type { ZodType } from 'zod';
import WebSocketManager from '../../WebSocketManager';
import User from '../../../models/User';
import Word from '../../../models/Word';
import { toPublicGame } from '../../publicPayloads';
import {
  ChatMessageSchema,
  CurrentGameStateResponseSchema,
  GameEndedPayloadSchema,
  GameStartPayloadSchema,
  OnlineUsersUpdatePayloadSchema,
  PlayerEnteredGamePayloadSchema,
  PreGamePayloadSchema,
  PublicGameSchema,
  PublicOnlineUserSchema,
  PublicPlayerSchema,
  RematchPayloadSchema,
  SubmitWordFailurePayloadSchema,
  TimerStartPayloadSchema,
  TurnExpiredPayloadSchema
} from '../../contracts/payloads';

jest.mock('../../../models/User');
jest.mock('../../../models/Word');
jest.mock('../../TimerManager');
jest.mock('../../../models/Guest', () => require('../helpers/fakeGuestModel').fakeGuestModule);
jest.mock('../../../models/Game', () => require('../helpers/fakeGameModel').fakeGameModule);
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
const mockWord = Word as jest.Mocked<typeof Word>;

// What the app expects for each event. `null`: the event carries no payload.
const SCHEMAS: Record<string, ZodType | null> = {
  'online-users-update': OnlineUsersUpdatePayloadSchema,
  'player-entered-game': PlayerEnteredGamePayloadSchema,
  'pre-game': PreGamePayloadSchema,
  'opponent-ready': null,
  'game-start': GameStartPayloadSchema,
  'game-state-update': PublicGameSchema,
  'timer-start': TimerStartPayloadSchema,
  'turn-expired': TurnExpiredPayloadSchema,
  'submit-word-failure': SubmitWordFailurePayloadSchema,
  'receive-chat-message': ChatMessageSchema,
  'game-ended': GameEndedPayloadSchema,
  'rematch-offered': RematchPayloadSchema,
  'rematch-unavailable': RematchPayloadSchema
};

// Users as the database returns them: with an email, which must never be sent.
const ALICE = { _id: 'user-alice', email: 'alice@private.test', userName: 'alice', rating: 1180, country: 'US' };
const BOB = { _id: 'user-bob', email: 'bob@private.test', userName: 'bob', rating: 1020, country: null };

type Emit = { to: string; event: string; data: unknown };

function lean<T>(value: T) {
  return { lean: jest.fn().mockResolvedValue(value) } as any;
}

/** Every emit must have a schema and match it; returns the parse failures. */
function contractViolations(emits: Emit[]): string[] {
  const problems: string[] = [];
  for (const { to, event, data } of emits) {
    if (!(event in SCHEMAS)) {
      problems.push(`${event} → ${to}: no schema for this event (add one to SCHEMAS)`);
      continue;
    }
    const schema = SCHEMAS[event];
    if (schema === null) {
      if (data !== undefined) problems.push(`${event} → ${to}: expected no payload, got ${JSON.stringify(data)}`);
      continue;
    }
    const parsed = schema.safeParse(data);
    if (!parsed.success) problems.push(`${event} → ${to}: ${parsed.error.message}`);
  }
  return problems;
}

describe('Server → client contract', () => {
  let wsManager: WebSocketManager;
  let emits: Emit[];
  const seenEvents = new Set<string>();

  /** A socket whose direct emits (failures, reconnect timers) are captured too. */
  const socketOf = (userId: string) =>
    ({ id: `socket-${userId}`, data: { userId }, emit: jest.fn((event: string, data?: unknown) => emits.push({ to: userId, event, data })) }) as any;

  const sent = (event: string) => emits.filter((e) => e.event === event);

  /** Runs the real pre-game → ready flow; returns the new game's id. */
  async function startGame(): Promise<string> {
    mockUser.findById = jest.fn((id: string) => lean(id === ALICE._id ? ALICE : BOB)) as any;
    await (wsManager as any).createPreGame(ALICE._id, BOB._id);
    const gameId = Object.keys(games)[0];
    (wsManager as any).handlePlayerReady(socketOf(ALICE._id), { gameId, playerId: ALICE._id });
    (wsManager as any).handlePlayerReady(socketOf(BOB._id), { gameId, playerId: BOB._id });
    return gameId;
  }

  beforeEach(() => {
    onlineUsers.clear();
    Object.keys(games).forEach((key) => delete games[key]);
    jest.clearAllMocks();

    mockUser.find = jest.fn().mockReturnValue(lean([ALICE, BOB]));
    const httpServer = Object.assign(new EventEmitter(), { close: jest.fn((cb?: () => void) => cb?.()) }) as any;
    wsManager = new WebSocketManager(httpServer);

    emits = [];
    const io = (wsManager as any).getIoInstance();
    io.to = jest.fn((socketId: string) => ({
      emit: jest.fn((event: string, data?: unknown) => emits.push({ to: socketId, event, data }))
    }));

    // Rating updates and passports hit the database; their values aren't under test.
    jest.spyOn(wsManager as any, 'updateUserStats').mockResolvedValue({ player1Change: 14, player2Change: -14 });
    jest.spyOn(wsManager as any, 'collectPassport').mockResolvedValue(undefined);

    onlineUsers.set(ALICE._id, `socket-${ALICE._id}`);
    onlineUsers.set(BOB._id, `socket-${BOB._id}`);
  });

  afterEach(async () => {
    (wsManager as any).stopCleanup();
    await new Promise<void>((resolve) => (wsManager as any).getIoInstance().close(() => resolve()));
    emits.forEach((e) => seenEvents.add(e.event));
    expect(contractViolations(emits)).toEqual([]);
  });

  afterAll(() => {
    // Guards the tests themselves: each schema'd event was really exercised.
    expect([...seenEvents].sort()).toEqual(Object.keys(SCHEMAS).sort());
  });

  it('online-users-update lists registered users and guests', async () => {
    onlineUsers.set('guest-abc123', 'socket-guest');

    await (wsManager as any).broadcastOnlineUsers();

    expect(sent('online-users-update')).toHaveLength(3);
  });

  it('pre-game, then game-start and timer-start once both players are ready', async () => {
    await startGame();

    expect(sent('pre-game')).toHaveLength(2);
    expect(sent('opponent-ready')).toHaveLength(2);
    expect(sent('game-start')).toHaveLength(2);
    expect(sent('timer-start')).toHaveLength(2);
  });

  it('players keep their rating once the game starts', async () => {
    await startGame();

    const [preGame] = sent('pre-game');
    const [start] = sent('game-start');
    expect((start.data as any).gameData.player1.rating).toBe((preGame.data as any).player1.rating);
    expect((start.data as any).gameData.player2.rating).toBe(BOB.rating);
  });

  it('GET /api/getCurrentGameState body, during pre-game and in play', async () => {
    // The route sends { game: { ...toPublicGame(game), gameId } } (server.ts).
    const bodyFor = (gameId: string) => ({ game: { ...toPublicGame(games[gameId]), gameId } });

    mockUser.findById = jest.fn((id: string) => lean(id === ALICE._id ? ALICE : BOB)) as any;
    await (wsManager as any).createPreGame(ALICE._id, BOB._id);
    const gameId = Object.keys(games)[0];
    const duringPreGame = CurrentGameStateResponseSchema.parse(bodyFor(gameId));
    expect(duringPreGame.game.ratingChanges).toBeDefined();
    expect(duringPreGame.game.player1.rating).toBe(ALICE.rating);

    (wsManager as any).handlePlayerReady(socketOf(ALICE._id), { gameId, playerId: ALICE._id });
    (wsManager as any).handlePlayerReady(socketOf(BOB._id), { gameId, playerId: BOB._id });
    expect(() => CurrentGameStateResponseSchema.parse(bodyFor(gameId))).not.toThrow();
  });

  it('game-state-update after a valid move', async () => {
    const gameId = await startGame();
    mockWord.findOne = jest.fn().mockResolvedValue({ word: 'low', description: 'not high' }) as any;

    await (wsManager as any).handleSubmitWord(socketOf(ALICE._id), {
      gameId,
      word: 'LOW',
      selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }, { row: 3, column: 4 }],
      newLetterCell: { row: 3, column: 4 }
    });

    const updates = sent('game-state-update');
    expect(updates).toHaveLength(2);
    expect((updates[0].data as any).lastNewLetterCell).toEqual({ row: 3, column: 4 });
  });

  it('submit-word-failure and a resync for a word not in the dictionary', async () => {
    const gameId = await startGame();
    mockWord.findOne = jest.fn().mockResolvedValue(null) as any;

    await (wsManager as any).handleSubmitWord(socketOf(ALICE._id), {
      gameId,
      word: 'LOQ',
      selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }, { row: 3, column: 4 }],
      newLetterCell: { row: 3, column: 4 }
    });

    expect(sent('submit-word-failure')).toEqual([{ to: ALICE._id, event: 'submit-word-failure', data: 'Word not found' }]);
  });

  it('receive-chat-message', async () => {
    const gameId = await startGame();

    (wsManager as any).handleSendChatMessage(socketOf(BOB._id), { gameId, senderId: BOB._id, message: ' good luck ' });

    expect(sent('receive-chat-message')).toHaveLength(2);
  });

  it('turn-expired after a missed turn', async () => {
    const gameId = await startGame();

    await (wsManager as any).handleTurnExpiry(gameId);

    expect(sent('turn-expired')).toHaveLength(2);
  });

  it('game-ended with a reason when a player quits', async () => {
    const gameId = await startGame();

    await (wsManager as any).handleQuitGame(socketOf(BOB._id), { gameId, playerId: BOB._id });

    const ended = sent('game-ended').map((e) => e.data as any);
    expect(ended.map((e) => e.result).sort()).toEqual(['lose', 'win']);
    expect(ended.every((e) => typeof e.reason === 'string')).toBe(true);
  });

  it('rematch-offered, then rematch-unavailable when the opponent leaves', async () => {
    const gameId = await startGame();
    await (wsManager as any).handleQuitGame(socketOf(BOB._id), { gameId, playerId: BOB._id });

    await (wsManager as any).rematchManager.handleOffer(socketOf(ALICE._id), { gameId });
    (wsManager as any).rematchManager.handleLeave(socketOf(BOB._id), { gameId });

    expect(sent('rematch-offered')).toEqual([{ to: `socket-${BOB._id}`, event: 'rematch-offered', data: { gameId } }]);
    expect(sent('rematch-unavailable')).toEqual([
      { to: `socket-${ALICE._id}`, event: 'rematch-unavailable', data: { gameId } }
    ]);
  });

  it('game-ended without a reason when the board fills up', async () => {
    const gameId = await startGame();
    // Fill every cell but (3,4), so LOW ending there completes the board.
    games[gameId].gameGrid = games[gameId].gameGrid.map((row: string[], r: number) =>
      r === 2 ? row : row.map((_, c) => (r === 3 && c === 4 ? '' : 'X'))
    );
    mockWord.findOne = jest.fn().mockResolvedValue({ word: 'low' }) as any;

    await (wsManager as any).handleSubmitWord(socketOf(ALICE._id), {
      gameId,
      word: 'LOW',
      selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }, { row: 3, column: 4 }],
      newLetterCell: { row: 3, column: 4 }
    });

    const ended = sent('game-ended').map((e) => e.data as any);
    expect(ended).toEqual([
      { gameId, result: 'win', ratingChange: 14 },
      { gameId, result: 'lose', ratingChange: -14 }
    ]);
  });
});

describe('The contract is strict', () => {
  const player = {
    id: 'user-alice',
    userName: 'alice',
    rating: 1180,
    score: 0,
    selectedCells: [],
    words: [],
    country: 'US'
  };

  it('rejects an email on another player', () => {
    expect(PublicPlayerSchema.safeParse({ ...player, email: 'alice@private.test' }).success).toBe(false);
    expect(
      PublicOnlineUserSchema.safeParse({ _id: 'u', userName: 'a', rating: 1000, country: null, email: 'a@b.c' }).success
    ).toBe(false);
  });

  it('rejects a player without the fields the app reads', () => {
    const { rating: _rating, ...withoutRating } = player;
    expect(PublicPlayerSchema.safeParse(withoutRating).success).toBe(false);
  });

  it('rejects a grid that is not 5×5', () => {
    const game = toPublicGame({
      player1: player,
      player2: { ...player, id: 'user-bob' },
      gameGrid: [['', '', '', '', '']],
      turn: 'user-alice',
      lastSubmittedWord: '',
      lastSubmittedCells: [],
      lastNewLetterCell: null,
      status: 'inProgress',
      startingWord: 'HELLO',
      messages: [],
      wordDefinitions: {}
    });
    expect(PublicGameSchema.safeParse(game).success).toBe(false);
  });
});
