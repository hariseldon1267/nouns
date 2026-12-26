/**
 * WebSocketManager Rematch Tests
 *
 * PURPOSE:
 * After a game ends both players stay on the result screen. Either may offer a
 * rematch (`offer-rematch`); once both have, a new pre-game starts with the
 * other player moving first. Leaving for the lobby, going offline or starting
 * another game withdraws it, and the opponent hears `rematch-unavailable`.
 *
 * The state lives in RematchManager, in memory only (like invites).
 */

import { EventEmitter } from 'events';
import WebSocketManager from '../../WebSocketManager';
import User from '../../../models/User';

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

const ALICE = { _id: 'user-alice', userName: 'alice', rating: 1000, country: null };
const BOB = { _id: 'user-bob', userName: 'bob', rating: 1000, country: null };
const CAROL = { _id: 'user-carol', userName: 'carol', rating: 1000, country: null };
const USERS: Record<string, any> = { [ALICE._id]: ALICE, [BOB._id]: BOB, [CAROL._id]: CAROL };

type Emit = { to: string; event: string; data: unknown };

function lean<T>(value: T) {
  return { lean: jest.fn().mockResolvedValue(value) } as any;
}

describe('WebSocketManager - Rematch', () => {
  let wsManager: WebSocketManager;
  let emits: Emit[];

  const socketOf = (userId: string) =>
    ({
      id: `socket-${userId}`,
      data: { userId },
      emit: jest.fn((event: string, data?: unknown) => emits.push({ to: `socket-${userId}`, event, data }))
    }) as any;

  const sent = (event: string, userId?: string) =>
    emits.filter((e) => e.event === event && (!userId || e.to === `socket-${userId}`));

  const ws = () => wsManager as any;

  /** Starts a game between the two and has `quitter` quit it; returns its id. */
  async function finishedGame(player1: string, player2: string, quitter = player1): Promise<string> {
    await ws().createPreGame(player1, player2);
    const gameId = Object.keys(games).find(
      (id) => games[id].player1.id === player1 && games[id].player2.id === player2
    )!;
    ws().handlePlayerReady(socketOf(player1), { gameId, playerId: player1 });
    ws().handlePlayerReady(socketOf(player2), { gameId, playerId: player2 });
    await ws().handleQuitGame(socketOf(quitter), { gameId, playerId: quitter });
    expect(games[gameId]).toBeUndefined();
    emits = [];
    return gameId;
  }

  const gameBetween = (a: string, b: string) =>
    Object.entries(games).find(([, g]) => [g.player1.id, g.player2.id].sort().join() === [a, b].sort().join());

  beforeEach(() => {
    onlineUsers.clear();
    Object.keys(games).forEach((key) => delete games[key]);
    jest.clearAllMocks();

    mockUser.find = jest.fn().mockReturnValue(lean(Object.values(USERS)));
    mockUser.findById = jest.fn((id: string) => lean(USERS[id])) as any;
    const httpServer = Object.assign(new EventEmitter(), { close: jest.fn((cb?: () => void) => cb?.()) }) as any;
    wsManager = new WebSocketManager(httpServer);

    emits = [];
    ws().getIoInstance().to = jest.fn((socketId: string) => ({
      emit: jest.fn((event: string, data?: unknown) => emits.push({ to: socketId, event, data }))
    }));
    jest.spyOn(ws(), 'updateUserStats').mockResolvedValue({ player1Change: 16, player2Change: -16 });
    jest.spyOn(ws(), 'collectPassport').mockResolvedValue(undefined);

    for (const id of Object.keys(USERS)) onlineUsers.set(id, `socket-${id}`);
  });

  afterEach(async () => {
    ws().stopCleanup();
    await new Promise<void>((resolve) => ws().getIoInstance().close(() => resolve()));
  });

  it('an offer reaches the opponent, and no game starts yet', async () => {
    const gameId = await finishedGame(ALICE._id, BOB._id);

    await ws().rematchManager.handleOffer(socketOf(ALICE._id), { gameId });

    expect(sent('rematch-offered')).toEqual([{ to: `socket-${BOB._id}`, event: 'rematch-offered', data: { gameId } }]);
    expect(Object.keys(games)).toHaveLength(0);
  });

  it('once both offer, a new pre-game starts with the last game\'s player 2 moving first', async () => {
    const gameId = await finishedGame(ALICE._id, BOB._id);

    await ws().rematchManager.handleOffer(socketOf(ALICE._id), { gameId });
    await ws().rematchManager.handleOffer(socketOf(BOB._id), { gameId });

    const [, rematch] = gameBetween(ALICE._id, BOB._id)!;
    expect(rematch.player1.id).toBe(BOB._id);
    expect(rematch.turn).toBe(BOB._id);
    expect(rematch.messages).toEqual([]);
    expect(sent('pre-game')).toHaveLength(2);
    expect(sent('rematch-unavailable')).toEqual([]);
  });

  it('offering twice from the same player does not start a game', async () => {
    const gameId = await finishedGame(ALICE._id, BOB._id);

    await ws().rematchManager.handleOffer(socketOf(ALICE._id), { gameId });
    await ws().rematchManager.handleOffer(socketOf(ALICE._id), { gameId });

    expect(Object.keys(games)).toHaveLength(0);
  });

  it('leaving for the lobby withdraws it: the opponent is told, and a later offer is refused', async () => {
    const gameId = await finishedGame(ALICE._id, BOB._id);
    await ws().rematchManager.handleOffer(socketOf(ALICE._id), { gameId });

    ws().rematchManager.handleLeave(socketOf(BOB._id), { gameId });
    expect(sent('rematch-unavailable')).toEqual([
      { to: `socket-${ALICE._id}`, event: 'rematch-unavailable', data: { gameId } }
    ]);

    emits = [];
    await ws().rematchManager.handleOffer(socketOf(BOB._id), { gameId });
    expect(sent('rematch-unavailable', BOB._id)).toHaveLength(1);
    expect(Object.keys(games)).toHaveLength(0);
  });

  it('an offer to an opponent who went offline is refused', async () => {
    const gameId = await finishedGame(ALICE._id, BOB._id);
    onlineUsers.delete(BOB._id);

    await ws().rematchManager.handleOffer(socketOf(ALICE._id), { gameId });

    expect(sent('rematch-unavailable', ALICE._id)).toHaveLength(1);
    expect(sent('rematch-offered')).toEqual([]);
  });

  it('logging out withdraws it', async () => {
    const gameId = await finishedGame(ALICE._id, BOB._id);

    ws().handleUserLogout(socketOf(BOB._id));

    expect(sent('rematch-unavailable', ALICE._id)).toEqual([
      { to: `socket-${ALICE._id}`, event: 'rematch-unavailable', data: { gameId } }
    ]);
  });

  it('starting another game withdraws it, and the opponent is told', async () => {
    const gameId = await finishedGame(ALICE._id, BOB._id);

    await ws().createPreGame(BOB._id, CAROL._id);

    expect(sent('rematch-unavailable', ALICE._id)).toEqual([
      { to: `socket-${ALICE._id}`, event: 'rematch-unavailable', data: { gameId } }
    ]);
    emits = [];
    await ws().rematchManager.handleOffer(socketOf(ALICE._id), { gameId });
    expect(sent('rematch-unavailable', ALICE._id)).toHaveLength(1);
  });

  it('only the game\'s players can offer', async () => {
    const gameId = await finishedGame(ALICE._id, BOB._id);

    await ws().rematchManager.handleOffer(socketOf(CAROL._id), { gameId });
    await ws().rematchManager.handleOffer(socketOf(ALICE._id), { gameId });

    expect(sent('rematch-offered')).toEqual([{ to: `socket-${BOB._id}`, event: 'rematch-offered', data: { gameId } }]);
    expect(sent('rematch-unavailable', CAROL._id)).toHaveLength(1);
    expect(Object.keys(games)).toHaveLength(0);
  });

  it('a player reconnecting to the result screen gets the opponent\'s offer again', async () => {
    const gameId = await finishedGame(ALICE._id, BOB._id);
    await ws().rematchManager.handleOffer(socketOf(ALICE._id), { gameId });
    emits = [];

    ws().handleUserConnected(socketOf(BOB._id));

    expect(sent('rematch-offered', BOB._id)).toEqual([
      { to: `socket-${BOB._id}`, event: 'rematch-offered', data: { gameId } }
    ]);
  });
});
