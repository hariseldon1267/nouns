/**
 * POST /register-guest: a guest turns into a registered account.
 *
 * - Stats are carried over only for the guest proven by the request's guest
 *   token. Guest ids are public (the online list shows them), so a body naming
 *   someone else's guest id must not get their stats.
 * - The old guest id is handed to the socket layer (onGuestConverted) so it
 *   leaves the online list at once, with or without keeping stats.
 *
 * Calls the route handler directly with mock req/res; no server or database.
 */

import GuestManager from '../GuestManager';
import { issueGuestToken } from '../auth/tokens';
import { createAuthRouter } from '../routes/auth';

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
  revokeRefreshToken: jest.fn()
}));
jest.mock('../utils', () => ({ getCountryFromRequest: jest.fn().mockReturnValue(null) }));

import User from '../../models/User';

const GUEST = 'guest-11111111-aaaa';
const OTHER_GUEST = 'guest-22222222-bbbb';
const EARNED = { rating: 1016, wins: 1, losses: 0, draws: 0 };

function setup() {
  const guestManager = new GuestManager();
  guestManager.stopCleanup();
  for (const id of [GUEST, OTHER_GUEST]) {
    guestManager.setRating(id, EARNED.rating);
    guestManager.setStats(id, { wins: EARNED.wins, losses: EARNED.losses, draws: EARNED.draws });
  }
  const onGuestConverted = jest.fn();
  const router = createAuthRouter(guestManager, onGuestConverted);
  const layer = (router as any).stack.find((l: any) => l.route?.path === '/register-guest');
  const handler = layer.route.stack[0].handle;

  async function register(opts: { token?: string; guestStats?: any }) {
    const req: any = {
      body: { email: 'new@test.com', password: 'password123', userName: 'newname', guestStats: opts.guestStats ?? null },
      headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
      get: (name: string) => undefined
    };
    const res: any = { status: jest.fn().mockReturnThis(), send: jest.fn().mockReturnThis(), cookie: jest.fn() };
    await handler(req, res);
    return res;
  }

  return { guestManager, onGuestConverted, register };
}

const createdUser = () => (User as unknown as jest.Mock).mock.lastCall[0];

describe('POST /register-guest', () => {
  beforeEach(() => jest.clearAllMocks());

  it('keeps the stats of the guest who proves it with their token, and takes that guest offline', async () => {
    const { guestManager, onGuestConverted, register } = setup();

    const res = await register({ token: issueGuestToken(GUEST), guestStats: { guestId: GUEST, ...EARNED } });

    expect(res.status).toHaveBeenCalledWith(201);
    expect(createdUser()).toMatchObject(EARNED);
    expect(onGuestConverted).toHaveBeenCalledWith(GUEST);
    expect(guestManager.getStats(GUEST)).toEqual({ rating: 1000, wins: 0, losses: 0, draws: 0 });
  });

  it("starting fresh still takes the guest offline", async () => {
    const { onGuestConverted, register } = setup();

    await register({ token: issueGuestToken(GUEST) });

    expect(createdUser()).toMatchObject({ rating: 1000, wins: 0 });
    expect(onGuestConverted).toHaveBeenCalledWith(GUEST);
  });

  it("ignores another guest's id: no stolen stats, and that guest stays online", async () => {
    const { guestManager, onGuestConverted, register } = setup();

    await register({ token: issueGuestToken(GUEST), guestStats: { guestId: OTHER_GUEST, ...EARNED } });

    expect(createdUser()).toMatchObject({ rating: 1000, wins: 0 });
    expect(onGuestConverted).not.toHaveBeenCalledWith(OTHER_GUEST);
    expect(guestManager.getStats(OTHER_GUEST)).toMatchObject(EARNED);
  });

  it('without a guest token, carries nothing over and drops nobody', async () => {
    const { guestManager, onGuestConverted, register } = setup();

    await register({ guestStats: { guestId: GUEST, ...EARNED } });

    expect(createdUser()).toMatchObject({ rating: 1000, wins: 0 });
    expect(onGuestConverted).not.toHaveBeenCalled();
    expect(guestManager.getStats(GUEST)).toMatchObject(EARNED);
  });
});
