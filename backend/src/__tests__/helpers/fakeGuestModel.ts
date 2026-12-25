/**
 * An in-memory stand-in for the Guest model (models/Guest.ts), so tests run
 * GuestManager's real code without MongoDB. Use it with:
 *
 *   jest.mock('<path>/models/Guest', () => require('<path>/helpers/fakeGuestModel').fakeGuestModule);
 *
 * and `seedGuest` / `storedGuest` / `clearGuests` to arrange and inspect.
 * Covers only the calls GuestManager makes.
 */

type Doc = {
  _id: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  country: string | null;
  expiresAt: Date;
};

const store = new Map<string, Doc>();

const lean = <T>(value: T) => ({ lean: () => Promise.resolve(value) });
const ids = (filter: any): string[] =>
  typeof filter._id === 'string' ? [filter._id] : filter._id?.$in ?? [];

const Guest = {
  create: jest.fn(async (doc: Doc) => {
    store.set(doc._id, { ...doc });
    return doc;
  }),
  findOneAndUpdate: jest.fn((filter: any, update: Partial<Doc>) => {
    const doc = store.get(filter._id);
    if (doc) Object.assign(doc, update);
    return lean(doc ? { ...doc } : null);
  }),
  updateOne: jest.fn(async (filter: any, update: Partial<Doc>) => {
    const doc = store.get(filter._id);
    if (doc) Object.assign(doc, update);
  }),
  updateMany: jest.fn(async (filter: any, update: Partial<Doc>) => {
    for (const id of ids(filter)) {
      const doc = store.get(id);
      if (doc) Object.assign(doc, update);
    }
  }),
  deleteOne: jest.fn(async (filter: any) => {
    store.delete(filter._id);
  })
};

export const fakeGuestModule = { __esModule: true, default: Guest };

/** A stored guest (defaults: a fresh guest at 1000). */
export function seedGuest(id: string, fields: Partial<Omit<Doc, '_id'>> = {}): void {
  store.set(id, {
    _id: id,
    rating: 1000,
    wins: 0,
    losses: 0,
    draws: 0,
    country: null,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    ...fields
  });
}

export function storedGuest(id: string): Doc | undefined {
  const doc = store.get(id);
  return doc && { ...doc };
}

export function clearGuests(): void {
  store.clear();
}

export { Guest as fakeGuest };
