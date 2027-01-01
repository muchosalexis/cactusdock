import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { lines, technical, parseChat, chatCommand } from '../src/server/logs.js';
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'muchosblock-'));
Object.assign(process.env, {
  TZ: 'Europe/Paris',
  SERVERS_DIR: root,
  DRIVE_STATE_DIR: root + '/state',
  GOOGLE_TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'),
  GOOGLE_CLIENT_ID: 'test',
  GOOGLE_CLIENT_SECRET: 'test',
  GOOGLE_REDIRECT_URI: 'https://example.test/return',
});
const { docker } = await import('../src/server/docker.js');
docker.listContainers = async () => [];
const { snapshot, recover, savingAlert } = await import('../src/server/saving.js');
const { createBackup, listBackups, installWorldFromZip, validateWorld, driveJob } =
  await import('../src/server/world.js');
const { expiredBackups, localDay } = await import('../src/server/retention.js');
const { renameBackup } = await import('../src/server/world.js');
const drive = await import('../src/server/drive.js');
const id = 'sandbox';
const dir = root + '/' + id;
const level = dir + '/data/world/level.dat';
for (const name of [id, 'second']) {
  await fs.mkdir(root + '/' + name + '/data/world', { recursive: true });
  await fs.writeFile(root + '/' + name + '/server.json', JSON.stringify({ id: name, createdAt: '2026-01-01' }));
}
after(() => fs.rm(root, { recursive: true, force: true }));
test('split log lines, routine filters and chat', () => {
  assert.equal(parseChat('[12:34:56 INFO]: <Alex> Hello').player, 'Alex');
  assert.equal(technical('[12:34:56] [Server thread/INFO]: <Alex> test: Saving disabled'), false);
  const rows = [];
  const emit = lines((line) => rows.push(line));
  emit('[21:26:05] [RCON Listener #1/INFO] [minecraft/GenericThread]: Thread RCON Cli');
  emit(
    'ent /0:0:0:0:0:0:0:1 started\n[21:26:05] [Server thread/INFO] [minecraft/MinecraftServer]: [Rcon: Automatic saving is now enabled]\n',
  );
  assert.deepEqual(rows.map(technical), [true, true]);
  assert.equal(technical(rows[0].replace('INFO', 'WARN')), false);
  assert.ok(
    technical(
      "[21:30:29] [Server thread/INFO] [de.ry.sa.Sable/]: Saving sub-levels for level 'ServerLevel[world]'/minecraft:overworld",
    ),
  );
  assert.equal(parseChat('[21:26:05] [Server thread/INFO]: <Alex> Hé !').text, 'Hé !');
  assert.ok(parseChat('[21:26:05] [Server thread/INFO] [minecraft/MinecraftServer]: [Rcon] hello').server);
  assert.equal(parseChat('[21:26:05] [Server thread/INFO]: Alex whispers to you: secret'), null);
  assert.equal(chatCommand('/stop'), 'say /stop');
  for (const bad of ['', '  ', 'hello\nstop', 'a'.repeat(257)]) assert.throws(() => chatCommand(bad));
});
test('failed flush and compression always resume saving', async () => {
  for (const failure of ['flush', 'zip']) {
    const calls = [];
    await assert.rejects(
      snapshot(
        id,
        async () => {
          throw Error('zip');
        },
        async (_, c) => {
          calls.push(c);
          return c === 'save-off'
            ? 'Automatic saving is now disabled'
            : c === 'save-on'
              ? 'Automatic saving is now enabled'
              : failure === 'flush'
                ? 'Failed'
                : 'Saved the game';
        },
      ),
      failure === 'flush' ? /flush/ : /zip/,
    );
    assert.equal(calls.at(-1), 'save-on');
    assert.equal(await savingAlert(id), false);
  }
});
test('failed save-on leaves persistent recovery marker', async () => {
  let tries = 0;
  await assert.rejects(
    snapshot(
      id,
      async () => {},
      async (_, c) => {
        if (c === 'save-on') {
          tries++;
          throw Error('offline');
        }
        return c === 'save-off' ? 'Automatic saving is now disabled' : 'Saved the game';
      },
    ),
    /CRITICAL/,
  );
  assert.equal(tries, 3);
  assert.ok(await savingAlert(id));
  await recover(id, async () => 'Automatic saving is now enabled');
  assert.equal(await savingAlert(id), false);
});
test('rotation and offline restore on temporary world', async () => {
  for (let i = 0; i < 6; i++) {
    await fs.writeFile(level, String(i));
    await createBackup(id, 'copy' + i, { auto: i % 2 === 0 });
  }
  assert.deepEqual(
    (await listBackups(id)).map((b) => b.name),
    ['copy5', 'copy4', 'copy3', 'copy2', 'copy1'],
  );
  await installWorldFromZip(id, dir + '/backups/copy2.zip');
  assert.equal(await fs.readFile(level, 'utf8'), '2');
  await assert.rejects(validateWorld(level));
});
test('OAuth, resumable transfer, retention, integrity and remote restore with fake Google', async (t) => {
  const files = [];
  let body;
  let metadata;
  let seq = 5;
  let probe = false;
  let denied = false;
  t.mock.method(globalThis, 'fetch', async (url, opts = {}) => {
    const u = new URL(url);
    const reply = (data) => Response.json(data);
    if (u.pathname === '/token') return reply({ access_token: 'access', refresh_token: 'never-store-plaintext' });
    if (u.pathname.endsWith('userinfo')) return reply({ email: 'user@example.test' });
    if (u.pathname.startsWith('/upload/')) {
      metadata = JSON.parse(opts.body);
      return new Response(null, { headers: { location: 'https://www.googleapis.com/session' } });
    }
    if (u.pathname === '/session') {
      if (!probe) {
        probe = true;
        return new Response(null, { status: 308 });
      }
      body = Buffer.from(opts.body);
      const item = {
        id: String(seq++),
        name: 'copy.zip',
        size: body.length,
        md5Checksum: crypto.createHash('md5').update(body).digest('hex'),
        appProperties: metadata.appProperties,
      };
      files.push(item);
      return reply(item);
    }
    if (u.searchParams.get('alt')) return new Response(body);
    if (opts.method === 'PATCH') {
      files.splice(
        files.findIndex((f) => f.id === u.pathname.split('/').pop()),
        1,
      );
      return reply({});
    }
    if (opts.method === 'POST') return reply({ id: 'folder' });
    if (denied) return new Response(null, { status: 403 });
    return reply({ files });
  });
  const state = new URL((await drive.connect(id, 'session')).url).searchParams.get('state');
  await assert.rejects(drive.callback({ state, code: 'code' }, 'wrong'));
  await drive.callback({ state, code: 'code' }, 'session');
  await assert.rejects(drive.callback({ state, code: 'code' }, 'session'));
  assert.equal((await drive.driveStatus('second')).connected, false);
  const tokenFile = (await fs.readdir(root + '/state'))[0];
  assert.ok(!(await fs.readFile(root + '/state/' + tokenFile, 'utf8')).includes('never-store-plaintext'));
  for (let i = 0; i < 5; i++) files.push({ id: String(i), appProperties: { createdAt: '2020-01-0' + (i + 1) } });
  await fs.writeFile(level, 'Drive');
  const result = await createBackup(id, 'remote');
  assert.equal(result.driveError, undefined);
  assert.equal(files.length, 5);
  assert.equal(files[0].id, '1');
  await fs.writeFile(level, 'changed');
  const job = await driveJob(id, '5', true);
  while (job.status === 'running') await new Promise((r) => setTimeout(r, 10));
  assert.equal(job.status, 'done', job.error);
  assert.equal(await fs.readFile(level, 'utf8'), 'Drive');
  const today = localDay().date;
  const dayAgo = (n) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);
  for (let n = 7; n > 0; n--) {
    const daily = dayAgo(n);
    files.push({ id: 'day' + n, appProperties: { createdAt: daily, daily } });
    await fs.copyFile(dir + '/backups/remote.zip', dir + '/backups/daily-' + daily + '.zip');
  }
  const midnight = await createBackup(id, null, { daily: today });
  assert.equal(midnight.driveError, undefined);
  for (const rows of [await drive.remoteBackups(id), await listBackups(id)]) {
    assert.equal(rows.length, 12);
    assert.equal(rows.filter((b) => !b.daily).length, 5);
    assert.deepEqual(
      rows
        .filter((b) => b.daily)
        .map((b) => b.daily)
        .sort(),
      Array.from({ length: 7 }, (_, i) => dayAgo(6 - i)),
    );
  }
  await renameBackup(id, midnight.name, 'renamed');
  await assert.rejects(createBackup(id, null, { daily: today }), /already exists/);
  await assert.rejects(createBackup(id, 'daily-' + today), /Reserved/);
  denied = true;
  const failed = await createBackup(id, 'local-only');
  assert.match(failed.driveError, /quota/);
  assert.equal((await listBackups(id))[0].name, 'local-only');
  await drive.disconnect(id);
  assert.equal((await drive.driveStatus(id)).connected, false);
});
test('authenticated chat websocket only sends public messages and constrains RCON', async (t) => {
  const { PassThrough } = await import('node:stream');
  const { createServer } = await import('node:http');
  const { once } = await import('node:events');
  const { WebSocket } = await import('ws');
  const { attachConsoleWs } = await import('../src/server/console.js');
  const { createSession } = await import('../src/server/auth.js');
  const events = new PassThrough(),
    logs = new PassThrough();
  const calls = [];
  const container = {
    logs: async () => logs,
    inspect: async () => ({ State: { Running: true } }),
    exec: async ({ Cmd }) => {
      calls.push(Cmd);
      return {
        inspect: async () => ({ ExitCode: 0 }),
        start: async () => {
          const s = new PassThrough();
          setImmediate(() => s.end());
          return s;
        },
      };
    },
  };
  t.mock.method(docker, 'listContainers', async () => [{ Id: id }]);
  t.mock.method(docker, 'getContainer', () => container);
  t.mock.method(docker, 'getEvents', async () => events);
  const http = createServer();
  attachConsoleWs(http);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const ws = new WebSocket('ws://127.0.0.1:' + http.address().port + '/ws/chat/' + id, {
    headers: { cookie: 'muchosblock_session=' + createSession() },
  });
  t.after(() => {
    ws.terminate();
    http.close();
  });
  const read = async () => JSON.parse((await once(ws, 'message'))[0]);
  assert.equal((await read()).type, 'reset');
  function write(line) {
    const data = Buffer.from('2026-01-01T00:00:00.000000000Z [12:34:56] [Server thread/INFO]: ' + line + '\n');
    const header = Buffer.alloc(8);
    header[0] = 1;
    header.writeUInt32BE(data.length, 4);
    logs.write(Buffer.concat([header, data]));
  }
  write('Alex whispers to you: secret');
  write('<Alex> Bonjour');
  assert.equal((await read()).text, 'Bonjour');
  ws.send(JSON.stringify({ type: 'chat', text: 'Hi\nstop' }));
  assert.equal((await read()).type, 'error');
  ws.send(JSON.stringify({ type: 'chat', text: 'Salut !' }));
  ws.send(JSON.stringify({ type: 'chat', text: 'Again' }));
  assert.match((await read()).text, /Wait/);
  assert.deepEqual(calls, [['rcon-cli', 'say Salut !']]);
  write('[Rcon] Salut !');
  assert.equal((await read()).server, true);
});

test('Paris midnight, daylight saving, missing dates and duplicates', () => {
  assert.deepEqual(localDay(new Date('2026-12-29T23:00:00Z')), { date: '2026-12-30', midnight: true });
  assert.equal(localDay(new Date('2026-07-14T22:00:00Z')).midnight, true);
  assert.equal(localDay(new Date('2026-07-14T23:00:00Z')).midnight, false);
  const days = ['2026-04-01', '2026-04-01', '2026-03-26', '2026-03-25'].map((daily) => ({ daily }));
  assert.deepEqual(expiredBackups(days, '2026-04-01'), [days[1], days[3]]);
});
