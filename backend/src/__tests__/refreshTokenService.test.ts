/**
 * refreshTokenService with a mocked RefreshToken model: rotation asks who the
 * owner is, and an owner who can no longer have a session (a guest whose
 * record is gone) gets every session revoked instead of a new token.
 */

import { rotateRefreshToken, revokeAllForUser, revokeRefreshToken } from '../auth/refreshTokenService';
import { hashRefreshToken, verifyAccessToken } from '../auth/tokens';

jest.mock('../../models/RefreshToken', () => {
  const RefreshToken: any = {
    findOne: jest.fn(),
    create: jest.fn().mockResolvedValue(undefined),
    updateMany: jest.fn().mockResolvedValue(undefined),
    findOneAndUpdate: jest.fn()
  };
  return { __esModule: true, default: RefreshToken };
});

import RefreshToken from '../../models/RefreshToken';
const model = RefreshToken as any;

function storedToken(userId: string) {
  return {
    userId,
    family: 'family-1',
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: undefined as Date | undefined,
    save: jest.fn().mockResolvedValue(undefined)
  };
}

beforeEach(() => jest.clearAllMocks());

it('issues a guest access token for a guest owner', async () => {
  model.findOne.mockResolvedValue(storedToken('guest-a'));

  const result = await rotateRefreshToken('plain', async () => ({ role: 'user', guest: true }));

  expect(result).toMatchObject({ userId: 'guest-a', guest: true });
  expect(verifyAccessToken(result!.accessToken)).toMatchObject({ sub: 'guest-a', guest: true });
  expect(model.findOne).toHaveBeenCalledWith({ tokenHash: hashRefreshToken('plain') });
});

it('a user owner gets no guest flag', async () => {
  model.findOne.mockResolvedValue(storedToken('user-1'));

  const result = await rotateRefreshToken('plain', async () => ({ role: 'admin' }));

  expect(result).toMatchObject({ guest: false, role: 'admin' });
  expect(verifyAccessToken(result!.accessToken)!.guest).toBeUndefined();
});

it('refuses, and revokes every session, when the owner can no longer have one', async () => {
  const record = storedToken('guest-gone');
  model.findOne.mockResolvedValue(record);

  const result = await rotateRefreshToken('plain', async () => null);

  expect(result).toBeNull();
  expect(model.create).not.toHaveBeenCalled();
  expect(model.updateMany).toHaveBeenCalledWith(
    { userId: 'guest-gone' },
    expect.objectContaining({ revokedAt: expect.any(Date), expiresAt: expect.any(Date) })
  );
});

it("revokeAllForUser lets the TTL index clear the rows within a day", async () => {
  await revokeAllForUser('guest-a');

  const [, update] = model.updateMany.mock.calls[0];
  expect(update.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
});

it("revokeRefreshToken returns the token's owner", async () => {
  model.findOneAndUpdate.mockReturnValue({ lean: () => Promise.resolve({ userId: 'guest-a' }) });

  expect(await revokeRefreshToken('plain')).toBe('guest-a');
  expect(await revokeRefreshToken(undefined)).toBeNull();
});
