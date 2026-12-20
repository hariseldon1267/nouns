/**
 * Requests without a usable JSON body, on a real Express app.
 *
 * Express 5 leaves `req.body` undefined when no body parser ran (a POST without
 * `Content-Type: application/json`); Express 4 gave `{}`. Handlers that
 * destructure the body must still answer with a validation error (4xx), and
 * errors that reach Express (malformed JSON, async handlers that throw) must
 * come back as JSON from `errorHandler`, never as Express's HTML error page.
 *
 * Runs the auth router behind the same middleware as server.ts on an ephemeral
 * port; the database layer is mocked.
 */

import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import GuestManager from '../GuestManager';
import { createAuthRouter } from '../routes/auth';
import { errorHandler } from '../errorHandler';

jest.mock('../../models/User', () => {
  const User: any = jest.fn();
  User.findOne = jest.fn().mockResolvedValue(null);
  User.exists = jest.fn().mockResolvedValue(null);
  return { __esModule: true, default: User };
});
jest.mock('../auth/refreshTokenService', () => ({
  issueRefreshToken: jest.fn(),
  rotateRefreshToken: jest.fn(),
  revokeRefreshToken: jest.fn()
}));
jest.mock('../utils', () => ({ getCountryFromRequest: jest.fn().mockReturnValue(null) }));
jest.mock('../logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import { logger } from '../logger';

const passport = require('passport');
require('../passportConfig');

let server: http.Server;
let baseUrl: string;
let guestManager: GuestManager;

beforeAll(async () => {
  guestManager = new GuestManager();
  guestManager.stopCleanup();

  const app = express();
  app.use(express.json());
  app.use(passport.initialize());
  app.use('/', createAuthRouter({} as any, guestManager));
  app.get('/boom', async () => {
    throw new Error('secret@example.com broke it');
  });
  app.use(errorHandler);

  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => jest.clearAllMocks());

// No Content-Type, so express.json() skips the request and req.body stays undefined.
const postWithoutBody = (path: string) => fetch(`${baseUrl}${path}`, { method: 'POST' });

describe('POST without a JSON body', () => {
  it.each([
    ['/register', 'Username is required'],
    ['/register-guest', 'Username is required'],
    ['/auth/guest-token', 'Valid guestId required']
  ])('%s answers 400 with its validation error', async (path, error) => {
    const res = await postWithoutBody(path);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
  });

  it('/login answers 400 (missing credentials), not 500', async () => {
    const res = await postWithoutBody('/login');

    expect(res.status).toBe(400);
  });
});

describe('errorHandler', () => {
  it('answers malformed JSON with a JSON 400 and logs no part of the body', async () => {
    const res = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"password": "hunter2"'
    });

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(await res.json()).toEqual({ error: 'Malformed JSON body' });
    expect(JSON.stringify((logger.warn as jest.Mock).mock.calls)).not.toContain('hunter2');
  });

  it('answers an async handler that throws with a JSON 500 and logs no error message', async () => {
    const res = await fetch(`${baseUrl}/boom`);

    expect(res.status).toBe(500);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify((logger.error as jest.Mock).mock.calls)).not.toContain('secret@example.com');
  });
});
