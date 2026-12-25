/**
 * An in-memory stand-in for the Game model (models/Game.ts), so tests run
 * GameStore's real code without MongoDB. Use it with:
 *
 *   jest.mock('<path>/models/Game', () => require('<path>/helpers/fakeGameModel').fakeGameModule);
 *
 * and `seedStoredGame` / `storedGame` / `clearStoredGames` to arrange and
 * inspect. Covers only the calls GameStore makes. Documents are deep-copied in
 * and out, like a real database: changing a game in memory doesn't change
 * what is stored until it is saved.
 */

type Doc = { _id: string; [key: string]: any };

const store = new Map<string, Doc>();
const copy = <T>(value: T): T => (value === undefined ? value : structuredClone(value));
const lean = <T>(value: T) => ({ lean: () => Promise.resolve(value) });

const matches = (doc: Doc, filter: any): boolean => {
  if (filter.$or) return filter.$or.some((f: any) => matches(doc, f));
  return Object.entries(filter).every(([path, value]) => {
    const actual = path.split('.').reduce((obj: any, key) => obj?.[key], doc);
    return actual === value;
  });
};

const Game = {
  replaceOne: jest.fn(async (filter: any, doc: Doc, options?: { upsert?: boolean }) => {
    if (store.has(filter._id) || options?.upsert) store.set(filter._id, copy({ ...doc, _id: filter._id }));
  }),
  findOne: jest.fn((filter: any) => {
    const doc = [...store.values()].find((d) => matches(d, filter));
    return lean(doc ? copy(doc) : null);
  }),
  deleteOne: jest.fn(async (filter: any) => {
    store.delete(filter._id);
  })
};

export const fakeGameModule = { __esModule: true, default: Game };

/** A stored game, as a previous instance would have saved it. */
export function seedStoredGame(id: string, game: Record<string, any>): void {
  store.set(id, copy({ turnEndsAt: null, ...game, _id: id, expiresAt: new Date(Date.now() + 86_400_000) }));
}

export function storedGame(id: string): Doc | undefined {
  return copy(store.get(id));
}

export function storedGameIds(): string[] {
  return [...store.keys()];
}

export function clearStoredGames(): void {
  store.clear();
}

export { Game as fakeGame };
