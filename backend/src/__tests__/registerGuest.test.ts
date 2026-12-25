/**
 * POST /register-guest: a guest turns into a registered account.
 *
 * - The guest is the one proven by the request's guest access token. Guest ids
 *   are public (the online list shows them), so an id in the body proves
 *   nothing and is ignored.
 * - The stats come from the server's record of that guest, never from the
 *   client; `keepStats: false` starts the account fresh.
 * - The guest ends: their sessions are revoked, their record deleted, and the
 *   socket layer takes the id offline at once (onGuestEnded).
 *
 * Calls the route handler directly with mock req/res; the Guest model is an
 * in-memory fake, the refresh-token service is mocked.
 */

import GuestManager from '../GuestManager';
import { issueAccessToken } from '../auth/tokens';
import { createAuthRouter } from '../routes/auth';
import { revokeAllForUser } from '../auth/refreshTokenService';
import { clearGuests, seedGuest, storedGuest } from './helpers/fakeGuestModel';

jest.mock('../../models/Guest', () => require('./helpers/fakeGuestModel').fakeGuestModule);
jest.mock('../../models/User', () => {
  const User: any = jest.fn().mockImplementation((data: any) => ({
    ...data,
    _id: { toString: () => 'new-user-id' },
    save: jest.fn().mockResolvedValue(undefined)
  }));
  User.findOne = jest.fn().mockResolvedValue(null);
  User.exists = jest.fn().mockResolvedValue(null);
  return { __esModule: true, default: User };
});
jest.mock('../auth/refreshTokenService', () => ({
  issueRefreshToken: jest.fn().mockResolvedValue('refresh-token'),
  rotateRefreshToken: jest.fn(),
  revokeRefreshToken: jest.fn(),
  revokeAllForUser: jest.fn()
}));
jest.mock('../utils', () => ({ getCountryFromRequest: jest.fn().mockReturnValue(null) }));

import User from '../../models/User';

const GUEST = 'guest-11111111-aaaa';
const OTHER_GUEST = 'guest-22222222-bbbb';
const EARNED = { rating: 1016, wins: 1, losses: 0, draws: 0 };

const guestToken = (id: string) => issueAccessToken({ sub: id, role: 'user', guest: true });

function setup() {
  const guestManager = new GuestManager();
  guestManager.stopCleanup();
  seedGuest(GUEST, EARNED);
  seedGuest(OTHER_GUEST, EARNED);
  const onGuestEnded = jest.fn();
  const router = createAuthRouter(guestManager, onGuestEnded);
  const layer = (router as any).stack.find((l: any) => l.route?.path === '/register-guest');
  const handler = layer.route.stack[0].handle;

  async function register(opts: { token?: string; body?: Record<string, unknown> }) {
    const req: any = {
      body: { email: 'new@test.com', password: 'password123', userName: 'newname', ...opts.body },
      headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
      get: (_name: string) => undefined
    };
    const res: any = { status: jest.fn().mockReturnThis(), send: jest.fn().mockReturnThis(), cookie: jest.fn() };
    await handler(req, res);
    return res;
  }

  return { onGuestEnded, register };
}

const createdUser = () => (User as unknown as jest.Mock).mock.lastCall[0];

describe('POST /register-guest', () => {
  beforeEach(() => {
    clearGuests();
    jest.clearAllMocks();
  });

  it("keeps the stats from the server's record of the guest the token proves, and ends that guest", async () => {
    const { onGuestEnded, register } = setup();

    const res = await register({ token: guestToken(GUEST) });

    expect(res.status).toHaveBeenCalledWith(201);
    expect(createdUser()).toMatchObject(EARNED);
    expect(revokeAllForUser).toHaveBeenCalledWith(GUEST);
    expect(storedGuest(GUEST)).toBeUndefined();
    expect(onGuestEnded).toHaveBeenCalledWith(GUEST);
  });

  it('ignores stats the client sends: only the server record counts', async () => {
    const { register } = setup();

    await register({ token: guestToken(GUEST), body: { guestStats: { guestId: GUEST, rating: 2400, wins: 99 } } });

    expect(createdUser()).toMatchObject(EARNED);
  });

  it('keepStats: false starts fresh, and still ends the guest', async () => {
    const { onGuestEnded, register } = setup();

    await register({ token: guestToken(GUEST), body: { keepStats: false } });

    expect(createdUser()).toMatchObject({ rating: 1000, wins: 0 });
    expect(storedGuest(GUEST)).toBeUndefined();
    expect(onGuestEnded).toHaveBeenCalledWith(GUEST);
  });

  it("ignores another guest's id in the body: no stolen stats, and that guest lives on", async () => {
    const { onGuestEnded, register } = setup();

    await register({ token: guestToken(GUEST), body: { guestStats: { guestId: OTHER_GUEST } } });

    expect(onGuestEnded).not.toHaveBeenCalledWith(OTHER_GUEST);
    expect(storedGuest(OTHER_GUEST)).toMatchObject(EARNED);
  });

  it('without a guest token, carries nothing over and ends nobody', async () => {
    const { onGuestEnded, register } = setup();

    await register({ body: { guestStats: { guestId: GUEST, ...EARNED } } });

    expect(createdUser()).toMatchObject({ rating: 1000, wins: 0 });
    expect(onGuestEnded).not.toHaveBeenCalled();
    expect(storedGuest(GUEST)).toMatchObject(EARNED);
  });
});
