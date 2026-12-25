/**
 * GameStore: the write-through cache that keeps running games in MongoDB
 * (handoff 19). The races a deploy or a slow database can cause.
 */

import GameStore from '../GameStore';

jest.mock('../../models/Game', () => require('./helpers/fakeGameModel').fakeGameModule);
import { fakeGame, seedStoredGame, storedGame, clearStoredGames } from './helpers/fakeGameModel';

const game = (words: string[] = []) => ({
  player1: { id: 'a', userName: 'a', rating: 1000, score: 0, selectedCells: [], words, isReady: true, country: null },
  player2: { id: 'b', userName: 'b', rating: 1000, score: 0, selectedCells: [], words: [], isReady: true, country: null },
  gameGrid: [['']],
  turn: 'a',
  lastSubmittedWord: '',
  lastSubmittedCells: [],
  lastNewLetterCell: null,
  status: 'inProgress',
  startingWord: 'HELLO',
  messages: [],
  wordDefinitions: {},
  turnEndsAt: 123
});

describe('GameStore', () => {
  let games: Record<string, any>;
  let store: GameStore;

  beforeEach(() => {
    clearStoredGames();
    jest.clearAllMocks();
    games = {};
    store = new GameStore(games);
  });

  it("writes one at a time per game, so a slow write can't overwrite a newer one", async () => {
    games.g = game(['ONE']);
    let finishFirst!: () => void;
    fakeGame.replaceOne.mockImplementationOnce(
      (filter: any, doc: any) =>
        new Promise<void>((resolve) => {
          finishFirst = () => {
            seedStoredGame(filter._id, doc);
            resolve();
          };
        })
    );

    const first = store.save('g');
    games.g.player1.words = ['ONE', 'TWO'];
    const second = store.save('g');
    await new Promise((resolve) => setImmediate(resolve));
    expect(fakeGame.replaceOne).toHaveBeenCalledTimes(1); // the second waits
    finishFirst();
    await Promise.all([first, second]);

    expect(storedGame('g')!.player1.words).toEqual(['ONE', 'TWO']);
  });

  it('a failed write is logged, not thrown, and the next one still runs', async () => {
    games.g = game();
    fakeGame.replaceOne.mockRejectedValueOnce(new Error('network'));

    await expect(store.save('g')).resolves.toBeUndefined();
    await store.save('g');

    expect(storedGame('g')).toBeDefined();
  });

  it('deletes after earlier writes, and a load already in flight cannot bring the ended game back', async () => {
    seedStoredGame('g', game());
    let finishFind!: () => void;
    const realFind = fakeGame.findOne.getMockImplementation()!;
    fakeGame.findOne.mockImplementationOnce((filter: any) => {
      const result = realFind(filter);
      return { lean: () => new Promise((resolve) => (finishFind = () => resolve(result.lean()))) } as any;
    });

    const loading = store.loadForPlayer('a'); // e.g. a reconnecting player's handshake
    await new Promise((resolve) => setImmediate(resolve));
    games.g = game(); // meanwhile the other player's request loaded it and the game ended
    await store.remove('g');
    finishFind();

    expect(await loading).toBeNull();
    expect(games.g).toBeUndefined();
    expect(storedGame('g')).toBeUndefined();
  });

  it('release saves the game and lets go of it without deleting it', async () => {
    games.g = game();

    await store.release('g');

    expect(games.g).toBeUndefined();
    expect(storedGame('g')!.turnEndsAt).toBe(123);
  });

  it('loads nothing once closed (shutting down)', async () => {
    seedStoredGame('g', game());
    store.close();

    expect(await store.load('g')).toBeNull();
    expect(await store.loadForPlayer('a')).toBeNull();
    expect(games).toEqual({});
  });
});
