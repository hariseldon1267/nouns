/**
 * The web app's refresh token lives only in an httpOnly cookie (handoff 18, part A).
 *
 * - Web clients get the refresh token as a cookie (HttpOnly, SameSite=Strict,
 *   Path=/auth, Secure in production) and never in the JSON body, so no script
 *   on the page can read it.
 * - Native clients (`X-Client: native`) have no cookies and get it in the body.
 * - /auth/refresh and /auth/logout read the cookie (or the body), and refuse
 *   requests from foreign origins (CSRF).
 *
 * Guests (part B): the server picks the id, the session is a refresh token in a
 * session cookie (gone when the browser closes), /auth/refresh resumes a guest
 * while their record exists, and logout ends the guest.
 *
 * Runs the auth router on a real Express app (cookie-parser included, as in
 * server.ts) on an ephemeral port; the database layer is mocked (Guest: an
 * in-memory fake).
 */

import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import GuestManager from '../GuestManager';
import { createAuthRouter } from '../routes/auth';
import { errorHandler } from '../errorHandler';
import {
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllForUser
} from '../auth/refreshTokenService';
import { verifyAccessToken } from '../auth/tokens';
import { clearGuests, seedGuest, storedGuest } from './helpers/fakeGuestModel';

const USER = { _id: 'user-1', email: 'u@test.com', userName: 'u', role: 'user', password: 'hashed' };

jest.mock('../../models/User', () => {
  const User: any = jest.fn();
  User.findOne = jest.fn();
  User.exists = jest.fn().mockResolvedValue(null);
  User.findById = jest.fn(() => ({ lean: jest.fn().mockResolvedValue({ role: 'user' }) }));
  return { __esModule: true, default: User };
});
jest.mock('../../models/Guest', () => require('./helpers/fakeGuestModel').fakeGuestModule);
jest.mock('bcrypt', () => ({ compare: jest.fn().mockResolvedValue(true) }));
jest.mock('../auth/refreshTokenService', () => ({
  issueRefreshToken: jest.fn(),
  rotateRefreshToken: jest.fn(),
  revokeRefreshToken: jest.fn(),
  revokeAllForUser: jest.fn()
}));
jest.mock('../utils', () => ({ getCountryFromRequest: jest.fn().mockReturnValue(null) }));

import User from '../../models/User';

const passport = require('passport');
const cookieParser = require('cookie-parser');
require('../passportConfig');

let server: http.Server;
let baseUrl: string;
const onGuestEnded = jest.fn();

// Which refresh token belongs to whom, for the rotateRefreshToken mock below.
const TOKEN_OWNERS: Record<string, string> = { 'refresh-1': USER._id, 'guest-refresh': 'guest-alive', 'gone-refresh': 'guest-gone' };

beforeAll(async () => {
  const guestManager = new GuestManager();
  guestManager.stopCleanup();

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(passport.initialize());
  app.use('/', createAuthRouter(guestManager, onGuestEnded));
  app.use(errorHandler);

  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  jest.clearAllMocks();
  clearGuests();
  (User as any).findOne.mockResolvedValue(USER);
  (issueRefreshToken as jest.Mock).mockResolvedValue('refresh-1');
  // Like the real service: ask the route's resolver about the token's owner,
  // and refuse when it says the owner can't have a session.
  (rotateRefreshToken as jest.Mock).mockImplementation(async (token: string | undefined, resolveClaims) => {
    const userId = token ? TOKEN_OWNERS[token] ?? USER._id : undefined;
    if (!userId) return null;
    const claims = await resolveClaims(userId);
    if (!claims) return null;
    return { refreshToken: 'refresh-2', accessToken: 'access-2', userId, role: claims.role, guest: !!claims.guest };
  });
});

const post = (path: string, opts: { headers?: Record<string, string>; body?: unknown } = {}) =>
  fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    body: JSON.stringify(opts.body ?? {})
  });

const login = (headers: Record<string, string> = {}) =>
  post('/login', { headers, body: { email: USER.email, password: 'password123' } });

/** The Set-Cookie headers of a response, one string per cookie. */
const setCookies = (res: Response) => res.headers.getSetCookie();

describe('web clients (no X-Client header)', () => {
  it('login sets the refresh cookie and keeps the token out of the body', async () => {
    const res = await login();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.accessToken).toEqual(expect.any(String));
    expect(body).not.toHaveProperty('refreshToken');
    const [cookie] = setCookies(res);
    expect(cookie).toMatch(/^refreshToken=refresh-1;/);
    expect(cookie).toMatch(/; HttpOnly/);
    expect(cookie).toMatch(/; SameSite=Strict/);
    expect(cookie).toMatch(/; Path=\/auth/);
    expect(cookie).not.toMatch(/; Secure/); // only in production, see below
  });

  it('the cookie is Secure in production', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const res = await login();
      expect(setCookies(res)[0]).toMatch(/; Secure/);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });

  it('refresh reads the cookie, rotates it, and keeps the new token out of the body', async () => {
    const res = await post('/auth/refresh', { headers: { Cookie: 'refreshToken=refresh-1' } });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(rotateRefreshToken).toHaveBeenCalledWith('refresh-1', expect.any(Function));
    expect(body).toEqual({ accessToken: 'access-2' });
    expect(setCookies(res)[0]).toMatch(/^refreshToken=refresh-2;.*Path=\/auth/);
  });

  it('refresh accepts a token from the body once (moving off localStorage) and answers with the cookie', async () => {
    const res = await post('/auth/refresh', { body: { refreshToken: 'old-local-storage-token' } });

    expect(res.status).toBe(200);
    expect(rotateRefreshToken).toHaveBeenCalledWith('old-local-storage-token', expect.any(Function));
    expect(await res.json()).toEqual({ accessToken: 'access-2' });
    expect(setCookies(res)[0]).toMatch(/^refreshToken=refresh-2;/);
  });

  it('refresh without a token is a 401 that clears the cookie', async () => {
    const res = await post('/auth/refresh');

    expect(res.status).toBe(401);
    expect(setCookies(res).every((c) => /^refreshToken=;/.test(c))).toBe(true);
  });

  it('logout revokes the cookie token and clears the cookie on /auth and the old /', async () => {
    const res = await post('/auth/logout', { headers: { Cookie: 'refreshToken=refresh-1' } });

    expect(res.status).toBe(200);
    expect(revokeRefreshToken).toHaveBeenCalledWith('refresh-1');
    const cleared = setCookies(res);
    expect(cleared).toEqual(
      expect.arrayContaining([expect.stringMatching(/Path=\/auth/), expect.stringMatching(/Path=\/(;|$)/)])
    );
    expect(cleared.every((c) => /^refreshToken=;/.test(c))).toBe(true);
  });
});

describe('native clients (X-Client: native)', () => {
  const native = { 'X-Client': 'native' };

  it('login returns the refresh token in the body', async () => {
    const body = await (await login(native)).json();

    expect(body.refreshToken).toBe('refresh-1');
  });

  it('refresh takes the token from the body and returns the new one in the body', async () => {
    const res = await post('/auth/refresh', { headers: native, body: { refreshToken: 'refresh-1' } });

    expect(await res.json()).toEqual({ accessToken: 'access-2', refreshToken: 'refresh-2' });
  });
});

describe('CSRF: cookie routes refuse foreign origins', () => {
  it.each(['/auth/refresh', '/auth/logout'])('%s refuses a request from another site', async (path) => {
    const res = await post(path, { headers: { Cookie: 'refreshToken=refresh-1', Origin: 'https://evil.example' } });

    expect(res.status).toBe(403);
    expect(rotateRefreshToken).not.toHaveBeenCalled();
    expect(revokeRefreshToken).not.toHaveBeenCalled();
  });

  it('accepts the page its own origin', async () => {
    const res = await post('/auth/refresh', { headers: { Cookie: 'refreshToken=refresh-1', Origin: baseUrl } });

    expect(res.status).toBe(200);
  });

  it('accepts the Expo web dev server', async () => {
    const res = await post('/auth/refresh', {
      headers: { Cookie: 'refreshToken=refresh-1', Origin: 'http://localhost:8081' }
    });

    expect(res.status).toBe(200);
  });
});

it('the legacy GET /logout is gone', async () => {
  const res = await fetch(`${baseUrl}/logout`);

  expect(res.status).toBe(404);
});

describe('guests', () => {
  it('POST /auth/guest creates a guest with a server-chosen id and a session cookie', async () => {
    const res = await post('/auth/guest', { body: { guestId: 'guest-i-want-this-one' } });
    const body = await res.json();

    expect(res.status).toBe(201);
    expect(body.guestId).toMatch(/^guest-[0-9a-f-]{36}$/);
    expect(body.guestId).not.toBe('guest-i-want-this-one');
    expect(storedGuest(body.guestId)).toMatchObject({ rating: 1000 });
    expect(verifyAccessToken(body.accessToken)).toMatchObject({ sub: body.guestId, guest: true });
    expect(issueRefreshToken).toHaveBeenCalledWith(body.guestId);
    expect(body).not.toHaveProperty('refreshToken');
    const [cookie] = setCookies(res);
    expect(cookie).toMatch(/^refreshToken=refresh-1;.*HttpOnly/);
    // A session cookie: no expiry, so the browser drops it when it closes.
    expect(cookie).not.toMatch(/Max-Age|Expires/i);
  });

  it('a native guest gets the refresh token in the body', async () => {
    const body = await (await post('/auth/guest', { headers: { 'X-Client': 'native' } })).json();

    expect(body.refreshToken).toBe('refresh-1');
  });

  it('there is no way to get a token for a chosen guest id: /auth/guest-token is gone', async () => {
    const res = await post('/auth/guest-token', { body: { guestId: 'guest-victim' } });

    expect(res.status).toBe(404);
  });

  it('refresh resumes a guest whose record exists, with a guest token and a session cookie', async () => {
    seedGuest('guest-alive');

    const res = await post('/auth/refresh', { headers: { Cookie: 'refreshToken=guest-refresh' } });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ accessToken: 'access-2', guestId: 'guest-alive' });
    expect(setCookies(res)[0]).not.toMatch(/Max-Age|Expires/i);
  });

  it('refresh refuses a guest whose record is gone (the app then starts a new guest)', async () => {
    const res = await post('/auth/refresh', { headers: { Cookie: 'refreshToken=gone-refresh' } });

    expect(res.status).toBe(401);
  });

  it('a registered refresh says nothing about guests', async () => {
    const body = await (await post('/auth/refresh', { headers: { Cookie: 'refreshToken=refresh-1' } })).json();

    expect(body).not.toHaveProperty('guestId');
  });

  it('logout ends a guest: every session revoked, record deleted, offline at once', async () => {
    seedGuest('guest-alive');
    (revokeRefreshToken as jest.Mock).mockResolvedValueOnce('guest-alive');

    const res = await post('/auth/logout', { headers: { Cookie: 'refreshToken=guest-refresh' } });

    expect(res.status).toBe(200);
    expect(revokeAllForUser).toHaveBeenCalledWith('guest-alive');
    expect(storedGuest('guest-alive')).toBeUndefined();
    expect(onGuestEnded).toHaveBeenCalledWith('guest-alive');
  });

  it('logout of a registered user ends no guest', async () => {
    (revokeRefreshToken as jest.Mock).mockResolvedValueOnce(USER._id);

    await post('/auth/logout', { headers: { Cookie: 'refreshToken=refresh-1' } });

    expect(revokeAllForUser).not.toHaveBeenCalled();
    expect(onGuestEnded).not.toHaveBeenCalled();
  });

  it('POST /auth/guest refuses a request from another site', async () => {
    const res = await post('/auth/guest', { headers: { Origin: 'https://evil.example' } });

    expect(res.status).toBe(403);
  });

  it('/api/currentUserData answers a guest with their stored stats', async () => {
    seedGuest('guest-alive', { rating: 1032, wins: 2 });
    const token = require('../auth/tokens').issueAccessToken({ sub: 'guest-alive', role: 'user', guest: true });

    const res = await fetch(`${baseUrl}/api/currentUserData`, { headers: { Authorization: `Bearer ${token}` } });

    expect(await res.json()).toMatchObject({ userId: 'guest-alive', guest: true, rating: 1032, wins: 2, email: null });
  });
});
