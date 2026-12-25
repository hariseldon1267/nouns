/**
 * Guest records (handoff 18): one-time players whose stats the server owns.
 *
 * - GuestManager is a write-through cache over the Guest collection: guests are
 *   created with a server-chosen id, loaded on connect, saved on every result,
 *   and deleted when they end. A new manager (a restarted server) loads the
 *   same guest from the store, so a deploy doesn't end guests.
 * - Cleanup: every sign of life pushes `expiresAt` (the TTL index) a day out,
 *   and connected guests are pushed forward by the hourly sweep, so a guest who
 *   is still playing never expires.
 * - A guest can't set their own rating: `user-connected` ignores the rating in
 *   the payload, and a registered opponent's Elo change uses the stored one.
 *
 * The Guest model is replaced by an in-memory fake (helpers/fakeGuestModel).
 */

import WebSocketManager from '../../WebSocketManager';
import GuestManager, { GUEST_GRACE_MS } from '../../GuestManager';
import Guest from '../../../models/Guest';
import User from '../../../models/User';
import { EventEmitter } from 'events';
import { clearGuests, seedGuest, storedGuest } from '../helpers/fakeGuestModel';

jest.mock('../../../models/Guest', () => require('../helpers/fakeGuestModel').fakeGuestModule);
jest.mock('../../../models/Game', () => require('../helpers/fakeGameModel').fakeGameModule);
jest.mock('../../../models/User');
jest.mock('../../../models/Word');
jest.mock('../../TimerManager');
jest.mock('../../state', () => ({ onlineUsers: new Map(), games: {} }));

import { onlineUsers } from '../../state';

const mockUser = User as jest.Mocked<typeof User>;
const DAY = GUEST_GRACE_MS;

/** Milliseconds from now until the stored guest expires. */
const expiresIn = (id: string) => storedGuest(id)!.expiresAt.getTime() - Date.now();

describe('GuestManager', () => {
  let guests: GuestManager;
  let connected: string[];

  beforeEach(() => {
    clearGuests();
    jest.clearAllMocks();
    connected = [];
    guests = new GuestManager(() => connected);
  });

  afterEach(() => guests.stopCleanup());

  it('creates a guest with a server-chosen id, at 1000, expiring a day out', async () => {
    const id = await guests.create('US');

    expect(id).toMatch(/^guest-[0-9a-f-]{36}$/);
    expect(storedGuest(id)).toMatchObject({ rating: 1000, wins: 0, losses: 0, draws: 0, country: 'US' });
    expect(expiresIn(id)).toBeGreaterThan(DAY - 5000);
    expect(guests.getStats(id)).toEqual({ rating: 1000, wins: 0, losses: 0, draws: 0 });
  });

  it('gives every guest a different id', async () => {
    expect(await guests.create(null)).not.toBe(await guests.create(null));
  });

  it('loads a stored guest (as a restarted server would) and marks them as seen', async () => {
    seedGuest('guest-a', { rating: 1150, wins: 3, country: 'FR', expiresAt: new Date(Date.now() + 1000) });

    expect(await guests.load('guest-a')).toBe(true);

    expect(guests.getStats('guest-a')).toEqual({ rating: 1150, wins: 3, losses: 0, draws: 0 });
    expect(guests.getCountry('guest-a')).toBe('FR');
    expect(expiresIn('guest-a')).toBeGreaterThan(DAY - 5000);
  });

  it('reports an unknown or ended guest as missing', async () => {
    expect(await guests.load('guest-nobody')).toBe(false);
    expect(await guests.load('not-a-guest')).toBe(false);
    expect(guests.has('guest-nobody')).toBe(false);
  });

  it('saves a result to the store and the cache', async () => {
    seedGuest('guest-a');
    await guests.load('guest-a');

    await guests.saveResult('guest-a', { rating: 1016, wins: 1, losses: 0, draws: 0 });

    expect(storedGuest('guest-a')).toMatchObject({ rating: 1016, wins: 1 });
    expect(guests.getRating('guest-a')).toBe(1016);
  });

  it('touch pushes the expiry a day out', async () => {
    seedGuest('guest-a', { expiresAt: new Date(Date.now() + 1000) });

    await guests.touch('guest-a');

    expect(expiresIn('guest-a')).toBeGreaterThan(DAY - 5000);
  });

  it('remove deletes the guest for good', async () => {
    seedGuest('guest-a');
    await guests.load('guest-a');

    await guests.remove('guest-a');

    expect(storedGuest('guest-a')).toBeUndefined();
    expect(guests.has('guest-a')).toBe(false);
    expect(await guests.load('guest-a')).toBe(false);
  });

  it('the sweep keeps connected guests from expiring and drops the others from the cache', async () => {
    seedGuest('guest-playing', { expiresAt: new Date(Date.now() + 1000) });
    seedGuest('guest-gone', { expiresAt: new Date(Date.now() + 1000) });
    await guests.load('guest-playing');
    await guests.load('guest-gone');
    // Both were loaded long ago; only one still has a socket.
    seedGuest('guest-playing', { expiresAt: new Date(Date.now() + 1000) });
    seedGuest('guest-gone', { expiresAt: new Date(Date.now() + 1000) });
    connected = ['guest-playing'];

    await guests.sweep();

    expect(expiresIn('guest-playing')).toBeGreaterThan(DAY - 5000);
    expect(expiresIn('guest-gone')).toBeLessThan(5000); // left to the TTL index
    expect(guests.has('guest-playing')).toBe(true);
    expect(guests.has('guest-gone')).toBe(false);
  });

  it('the schema declares the TTL index on expiresAt', () => {
    const realSchema = jest.requireActual('../../../models/Guest').default.schema;

    expect(realSchema.indexes()).toContainEqual([{ expiresAt: 1 }, { expireAfterSeconds: 0 }]);
    expect(Guest).toBeDefined();
  });
});

describe('WebSocketManager and guests', () => {
  let wsManager: WebSocketManager;

  const socketOf = (userId: string) =>
    ({ id: `socket-${userId}`, data: { userId }, emit: jest.fn(), handshake: { headers: {}, address: '127.0.0.1' } }) as any;

  beforeEach(() => {
    clearGuests();
    onlineUsers.clear();
    jest.clearAllMocks();
    mockUser.find = jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) });
    const httpServer = Object.assign(new EventEmitter(), { close: jest.fn((cb?: () => void) => cb?.()) }) as any;
    wsManager = new WebSocketManager(httpServer);
  });

  afterEach((done) => {
    wsManager.stopCleanup();
    wsManager.getIoInstance().close(() => done());
  });

  it('ignores the rating a guest sends on connect and keeps the stored one', async () => {
    seedGuest('guest-a', { rating: 1040 });

    await (wsManager as any).handleUserConnected(socketOf('guest-a'), { userId: 'guest-a', rating: 2400 });

    expect(onlineUsers.get('guest-a')).toBe('socket-guest-a');
    expect(wsManager.getGuestRating('guest-a')).toBe(1040);
    expect(storedGuest('guest-a')!.rating).toBe(1040);
  });

  it("computes a registered opponent's Elo change from the guest's stored rating", async () => {
    seedGuest('guest-a', { rating: 1400 });
    // The guest claims 400 on connect, hoping a win against them costs nothing.
    await (wsManager as any).handleUserConnected(socketOf('guest-a'), { rating: 400 });
    const user = { _id: 'user-1', rating: 1000, wins: 0, losses: 0, draws: 0, save: jest.fn() };
    mockUser.findById = jest.fn().mockResolvedValue(user) as any;

    const changes = await (wsManager as any).updateUserStats('guest-a', 'user-1', 'player2Wins');

    // A 1000 player beating a 1400 player gains about 29, as Elo says for 1400 (not 400).
    expect(changes.player2Change).toBe(29);
    expect(user.rating).toBe(1029);
    expect(storedGuest('guest-a')).toMatchObject({ rating: 1371, losses: 1 });
  });

  it('loads a guest who dropped out of the cache before applying a result', async () => {
    seedGuest('guest-a', { rating: 1200, wins: 4 });
    seedGuest('guest-b', { rating: 1000 });

    await (wsManager as any).updateUserStats('guest-a', 'guest-b', 'player1Wins');

    expect(storedGuest('guest-a')).toMatchObject({ wins: 5 });
    expect(storedGuest('guest-a')!.rating).toBeGreaterThan(1200);
  });

  it('a disconnect marks the guest as seen (their record expires a day later)', async () => {
    seedGuest('guest-a', { expiresAt: new Date(Date.now() + 1000) });
    onlineUsers.set('guest-a', 'socket-guest-a');

    (wsManager as any).handleDisconnect({ id: 'socket-guest-a' });
    await Promise.resolve();

    expect(expiresIn('guest-a')).toBeGreaterThan(DAY - 5000);
    clearTimeout((wsManager as any).disconnectTimeouts.get('guest-a'));
  });
});
