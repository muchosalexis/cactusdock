import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import cookieParser from 'cookie-parser';
import { WebSocket } from 'ws';
import { config } from '../src/server/config.js';
import { validPassword, verifySession, createSession } from '../src/server/auth.js';
import { buildRouter } from '../src/server/routes.js';
import { attachConsoleWs } from '../src/server/console.js';
import { docker } from '../src/server/docker.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('password policy and server-side expiry', (t) => {
  assert.equal(validPassword('change-me'), false);
  assert.equal(validPassword('a'.repeat(20)), false);
  assert.equal(validPassword(crypto.randomBytes(24).toString('hex')), true);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const session = createSession();
  assert.ok(verifySession(session));
  t.mock.timers.tick(12 * 3600000);
  assert.equal(verifySession(session), false);
});

test('HTTPS proxy, origin checks, failed login quota and logout including active sockets', async (t) => {
  config.password = crypto.randomBytes(24).toString('hex');
  config.serversDir = await fs.mkdtemp(path.join(os.tmpdir(), 'auth-test-'));
  await fs.mkdir(path.join(config.serversDir, 'demo'));
  await fs.writeFile(path.join(config.serversDir, 'demo/server.json'), '{"id":"demo"}');
  docker.listContainers = async () => [];
  docker.getEvents = async () => {
    throw new Error('offline');
  };
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json(), cookieParser(), buildRouter());
  const server = app.listen(0, '127.0.0.1');
  attachConsoleWs(server, app.get('trust proxy fn'));
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await fs.rm(config.serversDir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  config.origin = base.replace('http:', 'https:');
  const headers = {
    origin: config.origin,
    'x-forwarded-proto': 'https',
    'x-forwarded-for': '192.0.2.1',
    'content-type': 'application/json',
  };
  const post = (route, overrides = {}, password = config.password) =>
    fetch(base + '/auth/' + route, {
      method: 'POST',
      headers: { ...headers, ...overrides },
      body: JSON.stringify({ password }),
    });
  assert.equal((await post('login', { origin: 'https://other.example' })).status, 403);
  assert.equal((await post('login', { 'x-forwarded-proto': 'http' })).status, 403);
  for (let i = 0; i < 5; i++) assert.equal((await post('login', {}, 'wrong')).status, 401);
  const limited = await post('login');
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  headers['x-forwarded-for'] = '192.0.2.2';
  const login = await post('login');
  assert.equal(login.status, 200);
  const raw = login.headers.get('set-cookie');
  for (const attr of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=43200']) assert.ok(raw.includes(attr));
  headers.cookie = raw.split(';')[0];
  const me = async () => (await (await fetch(base + '/auth/me', { headers })).json()).authenticated;
  assert.ok(await me());
  const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws/chat/demo', { headers: { ...headers, 'x-forwarded-proto': 'wss' } });
  await once(ws, 'open');
  const closed = once(ws, 'close');
  assert.equal((await post('logout', { origin: 'https://other.example' })).status, 403);
  assert.ok(await me());
  assert.equal((await post('logout')).status, 200);
  assert.equal((await closed)[0], 4001);
  assert.equal(await me(), false);
});
