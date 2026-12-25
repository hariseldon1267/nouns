/**
 * WebSocketManager Privacy Tests
 *
 * PURPOSE:
 * A player's email must never reach another player. These tests capture what
 * the server sends (online list, pre-game, game-start, game-state-update, chat)
 * and assert no email is in it, even when the database or the stored game
 * still carries one (e.g. a projection mistake or a field added later).
 */

import WebSocketManager from '../../WebSocketManager';
import { EventEmitter } from 'events';
import User from '../../../models/User';
import Word from '../../../models/Word';
import { FALLBACK_DISPLAY_NAME, toPublicGame } from '../../publicPayloads';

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

const ALICE = { _id: 'user-alice', email: 'alice@private.test', userName: 'alice', rating: 1000, country: 'US' };
const BOB = { _id: 'user-bob', email: 'bob@private.test', userName: 'bob', rating: 1100, country: null };

type Emit = { socketId: string; event: string; data: any };

/** Fails if the payload mentions an email field or contains an address. */
function expectNoEmail(payload: unknown) {
  const json = JSON.stringify(payload);
  expect(json).not.toMatch(/email/i);
  expect(json).not.toContain('@');
}

function lean<T>(value: T) {
  return { lean: jest.fn().mockResolvedValue(value) } as any;
}

/** A stored game whose players still carry an email, as old state might. */
function gameWithLeakyPlayers() {
  const player = (u: typeof ALICE | typeof BOB) => ({
    id: u._id,
    email: u.email,
    userName: u.userName,
    score: 0,
    selectedCells: [],
    words: [],
    isReady: false,
    country: u.country
  });
  return {
    player1: player(ALICE),
    player2: player(BOB),
    gameGrid: [
      ['', '', '', '', ''],
      ['', '', '', '', ''],
      ['H', 'E', 'L', 'L', 'O'],
      ['', '', '', '', ''],
      ['', '', '', '', '']
    ],
    turn: ALICE._id,
    lastSubmittedWord: '',
    lastSubmittedCells: [],
    lastNewLetterCell: null,
    status: 'inProgress',
    startingWord: 'HELLO',
    messages: [],
    wordDefinitions: {},
    turnTimer: { secret: 'server-only' }
  } as any;
}

describe('WebSocketManager - Privacy (no emails to other players)', () => {
  let wsManager: WebSocketManager;
  let emits: Emit[];

  beforeEach(() => {
    onlineUsers.clear();
    Object.keys(games).forEach((key) => delete games[key]);
    jest.clearAllMocks();

    mockUser.find = jest.fn().mockReturnValue(lean([]));
    const httpServer = Object.assign(new EventEmitter(), { close: jest.fn((cb?: () => void) => cb?.()) }) as any;
    wsManager = new WebSocketManager(httpServer);

    emits = [];
    const io = (wsManager as any).getIoInstance();
    io.to = jest.fn((socketId: string) => ({
      emit: jest.fn((event: string, data: any) => emits.push({ socketId, event, data }))
    }));

    onlineUsers.set(ALICE._id, 'socket-alice');
    onlineUsers.set(BOB._id, 'socket-bob');
  });

  afterEach((done) => {
    (wsManager as any).stopCleanup();
    (wsManager as any).getIoInstance().close(() => done());
  });

  const sent = (event: string) => emits.filter((e) => e.event === event);

  describe('online players list', () => {
    it('does not ask the database for emails', async () => {
      await (wsManager as any).broadcastOnlineUsers();

      const [, projection] = (mockUser.find as jest.Mock).mock.calls[0];
      expect(projection).not.toMatch(/email/);
    });

    it('sends names but no emails, even if the database returns them', async () => {
      onlineUsers.set('guest-abc123', 'socket-guest');
      mockUser.find = jest.fn().mockReturnValue(lean([ALICE, BOB]));

      await (wsManager as any).broadcastOnlineUsers();

      const updates = sent('online-users-update');
      expect(updates).toHaveLength(3);
      for (const update of updates) {
        expectNoEmail(update.data);
        expect(update.data.onlineUsers.map((u: any) => u.userName)).toEqual(['alice', 'bob', 'Guest-abc123']);
      }
    });
  });

  describe('player details', () => {
    it('falls back to a generic name, never the email, when a user has no userName', async () => {
      mockUser.findById = jest.fn().mockReturnValue(lean({ ...ALICE, userName: undefined }));

      const details = await (wsManager as any).getUserDetails(ALICE._id);

      expect(details.userName).toBe(FALLBACK_DISPLAY_NAME);
      expectNoEmail(details);
    });

    it('describes guests without an email field', async () => {
      const details = await (wsManager as any).getUserDetails('guest-abc123');

      expect(details.userName).toBe('Guest-abc123');
      expect(details).not.toHaveProperty('email');
    });
  });

  describe('game payloads', () => {
    it('pre-game carries both players without emails, and the stored game has none', async () => {
      mockUser.findById = jest.fn((id: string) => lean(id === ALICE._id ? ALICE : BOB)) as any;

      await (wsManager as any).createPreGame(ALICE._id, BOB._id);

      const preGames = sent('pre-game');
      expect(preGames).toHaveLength(2);
      for (const preGame of preGames) {
        expectNoEmail(preGame.data);
        expect(preGame.data.player1.userName).toBe('alice');
        expect(preGame.data.player2.userName).toBe('bob');
      }
      expectNoEmail(Object.values(games));
    });

    it('game-start sends the game without emails or server-only state', () => {
      games['game-1'] = gameWithLeakyPlayers();

      (wsManager as any).handlePlayerReady({ id: 'socket-alice', data: { userId: ALICE._id } }, { gameId: 'game-1', playerId: ALICE._id });
      (wsManager as any).handlePlayerReady({ id: 'socket-bob', data: { userId: BOB._id } }, { gameId: 'game-1', playerId: BOB._id });

      const starts = sent('game-start');
      expect(starts).toHaveLength(2);
      for (const start of starts) {
        expectNoEmail(start.data);
        expect(start.data.gameData).not.toHaveProperty('turnTimer');
        expect(start.data.gameData.player1.userName).toBe('alice');
      }
    });

    it('game-state-update after a move has no emails', async () => {
      games['game-1'] = gameWithLeakyPlayers();
      mockWord.findOne = jest.fn().mockResolvedValue({ word: 'low' }) as any;
      jest.spyOn(wsManager as any, 'checkGameEnd').mockResolvedValue(undefined);

      await (wsManager as any).handleSubmitWord(
        { id: 'socket-alice', data: { userId: ALICE._id }, emit: jest.fn() },
        {
          gameId: 'game-1',
          word: 'LOW',
          selectedCells: [{ row: 2, column: 3 }, { row: 2, column: 4 }, { row: 3, column: 4 }],
          newLetterCell: { row: 3, column: 4 }
        }
      );

      const updates = sent('game-state-update');
      expect(updates).toHaveLength(2);
      for (const update of updates) {
        expectNoEmail(update.data);
        expect(update.data.player1.words).toEqual(['LOW']);
      }
    });

    it('chat messages name the sender without an email', () => {
      games['game-1'] = gameWithLeakyPlayers();

      (wsManager as any).handleSendChatMessage({ data: { userId: BOB._id } }, { gameId: 'game-1', senderId: BOB._id, message: 'hi' });

      const messages = sent('receive-chat-message');
      expect(messages).toHaveLength(2);
      expect(messages[0].data.senderName).toBe('bob');
      expectNoEmail(messages[0].data);
    });
  });

  describe('toPublicGame', () => {
    it('keeps only allow-listed fields', () => {
      const game = { ...gameWithLeakyPlayers(), someFutureSecret: 'x' };

      const pub = toPublicGame(game);

      expectNoEmail(pub);
      expect(pub).not.toHaveProperty('turnTimer');
      expect(pub).not.toHaveProperty('someFutureSecret');
      expect(pub.gameGrid).toBe(game.gameGrid);
    });
  });
});
