/**
 * Security headers (handoff 18, part C): the CSP allows only our own scripts
 * plus the web export's inline script by hash, read from the built HTML.
 */

import { createHash } from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

import { contentSecurityPolicy, inlineScriptHashes, securityHeaders } from '../securityHeaders';

const sha = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

describe('inlineScriptHashes', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'csp-'));
    fs.mkdirSync(path.join(root, 'admin'));
    const page = (inline: string) =>
      `<html><head><script defer="" src="/_expo/entry.js"></script></head>` +
      `<body><script id="_R_">${inline}</script></body></html>`;
    fs.writeFileSync(path.join(root, 'index.html'), page('globalThis.__EXPO_ROUTER_HYDRATE__=true;'));
    fs.writeFileSync(path.join(root, 'login.html'), page('globalThis.__EXPO_ROUTER_HYDRATE__=true;'));
    fs.writeFileSync(path.join(root, 'admin', 'users.html'), page('other();'));
    fs.writeFileSync(path.join(root, 'entry.js'), '<script>not html</script>');
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('hashes each distinct inline script once, in nested folders too, and skips src scripts', () => {
    expect(inlineScriptHashes(root)).toEqual(
      [sha('globalThis.__EXPO_ROUTER_HYDRATE__=true;'), sha('other();')].sort()
    );
  });

  it('gives no hashes when the export is not built', () => {
    expect(inlineScriptHashes(path.join(root, 'missing'))).toEqual([]);
  });

  // Guards the real export: if Expo starts emitting more inline scripts, the
  // hash list grows by itself; this only checks the reading still finds one.
  const exportRoot = path.join(__dirname, '../../../mobile/dist');
  (fs.existsSync(exportRoot) ? it : it.skip)('finds the inline script of the real web export', () => {
    expect(inlineScriptHashes(exportRoot).length).toBeGreaterThan(0);
  });
});

describe('contentSecurityPolicy', () => {
  const directives = (csp: string) =>
    Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));

  it('allows scripts only from this origin and the given hashes', () => {
    const csp = directives(contentSecurityPolicy(["'sha256-abc'"]));

    expect(csp['script-src']).toEqual(["'self'", "'sha256-abc'"]);
    expect(csp['script-src']).not.toContain("'unsafe-inline'");
    expect(csp['script-src']).not.toContain("'unsafe-eval'");
  });

  it('locks down the rest', () => {
    const csp = directives(contentSecurityPolicy([]));

    expect(csp).toMatchObject({
      'default-src': ["'self'"],
      'connect-src': ["'self'"],
      'object-src': ["'none'"],
      'base-uri': ["'none'"],
      'frame-ancestors': ["'none'"],
      'form-action': ["'self'"]
    });
  });
});

describe('securityHeaders middleware', () => {
  it('sets the CSP, nosniff and Referrer-Policy', async () => {
    const app = express();
    app.use(securityHeaders(["'sha256-abc'"]));
    app.get('/ok', (_req, res) => res.send('ok'));
    const server = http.createServer(app).listen(0);
    const { port } = server.address() as { port: number };

    try {
      // (Express's own 404 page replaces the CSP with a stricter default-src 'none'.)
      const res = await fetch(`http://127.0.0.1:${port}/ok`);
      expect(res.headers.get('content-security-policy')).toBe(contentSecurityPolicy(["'sha256-abc'"]));
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    } finally {
      server.close();
    }
  });
});
