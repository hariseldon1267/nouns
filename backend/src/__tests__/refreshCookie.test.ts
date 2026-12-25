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
 * Runs the auth router on a real Express app (cookie-parser included, as in
 * server.ts) on an ephemeral port; the database layer is mocked.
 */

import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import GuestManager from '../GuestManager';
import { createAuthRouter } from '../routes/auth';
import { errorHandler } from '../errorHandler';
import { issueRefreshToken, rotateRefreshToken, revokeRefreshToken } from '../auth/refreshTokenService';

const USER = { _id: 'user-1', email: 'u@test.com', userName: 'u', role: 'user', password: 'hashed' };

jest.mock('../../models/User', () => {
  const User: any = jest.fn();
  User.findOne = jest.fn();
  User.exists = jest.fn().mockResolvedValue(null);
  User.findById = jest.fn(() => ({ lean: jest.fn().mockResolvedValue({ role: 'user' }) }));
  return { __esModule: true, default: User };
});
jest.mock('bcrypt', () => ({ compare: jest.fn().mockResolvedValue(true) }));
jest.mock('../auth/refreshTokenService', () => ({
  issueRefreshToken: jest.fn(),
  rotateRefreshToken: jest.fn(),
  revokeRefreshToken: jest.fn()
}));
jest.mock('../utils', () => ({ getCountryFromRequest: jest.fn().mockReturnValue(null) }));

import User from '../../models/User';

const passport = require('passport');
const cookieParser = require('cookie-parser');
require('../passportConfig');

let server: http.Server;
let baseUrl: string;

beforeAll(async () => {
  const guestManager = new GuestManager();
  guestManager.stopCleanup();

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(passport.initialize());
  app.use('/', createAuthRouter(guestManager));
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
  (User as any).findOne.mockResolvedValue(USER);
  (issueRefreshToken as jest.Mock).mockResolvedValue('refresh-1');
  (rotateRefreshToken as jest.Mock).mockImplementation(async (token: string | undefined) =>
    token ? { refreshToken: 'refresh-2', accessToken: 'access-2', userId: USER._id, role: 'user' } : null
  );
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
