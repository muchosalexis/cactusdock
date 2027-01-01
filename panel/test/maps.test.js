import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { gzipSync } from 'node:zlib';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mb-map-'));
Object.assign(process.env, { SERVERS_DIR: root, HOST_SERVERS_DIR: root, PANEL_STATE_DIR: root, DRIVE_STATE_DIR: root });
const { docker } = await import('../src/server/docker.js');
docker.listContainers = async () => [];
docker.getContainer = () => ({
  inspect: async () => {
    throw Object.assign(Error(), { statusCode: 404 });
  },
});
const { normalizeMap, mapFiles, parsePositions, resetMap } = await import('../src/server/maps.js');
const { buildRouter } = await import('../src/server/routes.js');
const { createSession } = await import('../src/server/auth.js');
const app = express();
app.use(express.json());
app.use('/api', buildRouter());
mapFiles(app);
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
after(async () => {
  server.close();
  await fs.rm(root, { recursive: true, force: true });
});
const base = 'http://127.0.0.1:' + server.address().port;
const headers = { cookie: 'muchosblock_session=' + createSession(), 'Content-Type': 'application/json' };
const world = 'minecraft:overworld',
  nether = 'minecraft:the_nether';
const pin = { dimension: world, x: 10, y: 67, z: -16, label: 'Village' };
const settings = {
  enabled: true,
  public: false,
  accepted: true,
  dimensions: [world],
  markers: [pin],
  updatedAt: new Date().toISOString(),
};
test('maps require consent and generated dimensions, publication and players are opt-in', () => {
  const next = normalizeMap(settings, [world]);
  assert.equal(next.public, false);
  assert.equal(next.players, false);
  for (const bad of [
    { accepted: false },
    { dimensions: [] },
    { dimensions: [nether] },
    { markers: [{ ...pin, label: '<svg>' }] },
    { markers: [{ ...pin, z: Infinity }] },
    { markers: [{ ...pin, dimension: 'hidden' }] },
  ]) {
    assert.throws(() => normalizeMap({ ...settings, ...bad }, [world]), { status: 400 });
  }
});
test('positions join by name and exclude every unselected dimension', () => {
  const output =
    'Alex has the following entity data: [3.5d, 70.0d, -23.81d]Sam has the following entity data: [0d, 60d, 2d]';
  const dims =
    'Sam has the following entity data: "minecraft:the_nether"Alex has the following entity data: "minecraft:overworld"';
  const users = [{ name: 'Alex', uuid: '12345678-1234-1234-1234-123456789abc' }];
  assert.deepEqual(parsePositions(output, dims, users, [world]), [
    { name: 'Alex', uuid: users[0].uuid, dimension: world, position: { x: 3.5, y: 70, z: -23.81 } },
  ]);
  assert.deepEqual(parsePositions(output, '', users, [world]), []);
});
test('gate gallery, assets, tiles, markers, and live endpoints before and after changes', async () => {
  const folder = path.join(root, 'oasis'),
    data = path.join(folder, '.bluemap'),
    web = path.join(data, 'web');
  for (const dir of [
    'data/world/region',
    'data/world/DIM-1/region',
    'data/world/dimensions/mod/moon/region',
    '.bluemap/web/maps/overworld/tiles/0/x0',
    '.bluemap/web/maps/nether',
  ])
    await fs.mkdir(path.join(folder, dir), { recursive: true });
  await fs.writeFile(
    path.join(folder, 'server.json'),
    JSON.stringify({ name: 'Oasis', id: 'oasis', createdAt: '2026', extraEnv: { SECRET: 'private' } }),
  );
  const url = base + '/api/servers/oasis/map',
    view = base + '/maps/oasis/';
  const gallery = () => fetch(base + '/api/public/maps').then((r) => r.json());
  const put = (body) => fetch(url, { headers, method: 'PUT', body: JSON.stringify(body) });
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { method: 'PUT' })).status, 401);
  const defaults = await (await fetch(url, { headers })).json();
  assert.equal(defaults.enabled, false);
  assert.deepEqual(defaults.available, [world, nether, 'mod:moon']);
  assert.equal((await put({ ...settings, accepted: false })).status, 400);
  await fs.writeFile(path.join(data, 'map.json'), JSON.stringify(settings));
  await fs.writeFile(path.join(web, 'index.html'), '<head></head>');
  await fs.writeFile(
    path.join(web, 'settings.json'),
    JSON.stringify({ maps: ['overworld', 'nether'], scripts: ['unsafe'] }),
  );
  await fs.writeFile(path.join(web, 'maps/nether/settings.json'), '{}');
  const tile = 'maps/overworld/tiles/0/x0/z0.prbm';
  await fs.writeFile(path.join(web, tile + '.gz'), gzipSync('model'));
  const files = [
    '',
    'settings.json',
    'info.json',
    tile,
    'maps/overworld/live/players.json',
    'maps/overworld/live/markers.json',
  ];
  for (const file of files) assert.equal((await fetch(view + file)).status, 404);
  assert.deepEqual(await gallery(), []);
  assert.match(await (await fetch(view, { headers })).text(), /map-view-live.js/);
  assert.equal((await put({ ...settings, public: true })).status, 200);
  const cards = await gallery();
  assert.equal(cards.length, 1);
  assert.equal(cards[0].online, false);
  assert.equal(cards[0].extraEnv, undefined);
  for (const file of files) assert.equal((await fetch(view + file)).status, 200, file);
  assert.equal(await (await fetch(view + tile)).text(), 'model');
  const config = await (await fetch(view + 'settings.json')).json();
  assert.deepEqual(config.maps, ['overworld']);
  assert.deepEqual(config.scripts, []);
  const info = await (await fetch(view + 'info.json')).json();
  assert.deepEqual(info.players, []);
  assert.equal(info.markers[0].label, 'Village');
  for (const file of [
    'maps/nether/settings.json',
    'map.json',
    'maps/overworld/rstate/data',
    'config/core.conf',
    'data/minecraft-client.jar',
    'assets/%2e%2e%2fmap.json',
  ])
    assert.equal((await fetch(view + file)).status, 404, file);
  await put(settings);
  assert.deepEqual(await gallery(), []);
  for (const file of files) assert.equal((await fetch(view + file)).status, 404);
  await resetMap('oasis');
  assert.equal((await fetch(view, { headers })).status, 404);
  await assert.rejects(fs.access(web), { code: 'ENOENT' });
});

test('unpublishing during a render survives completion and old jobs cannot republish', async () => {
  const folder = path.join(root, 'lagoon/.bluemap');
  await fs.mkdir(path.join(root, 'lagoon/data/world/region'), { recursive: true });
  await fs.writeFile(path.join(root, 'lagoon/server.json'), JSON.stringify({ id: 'lagoon', name: 'Lagoon', createdAt: '2026' }));
  const url = base + '/api/servers/lagoon/map';
  const put = (body) => fetch(url, { method: 'PUT', headers, body: JSON.stringify(body) });
  let finish;
  const wait = new Promise((resolve) => {
    finish = resolve;
  });
  let started;
  const startedPromise = new Promise((resolve) => {
    started = resolve;
  });
  docker.listImages = async () => [{}];
  docker.createContainer = async (options) => {
    assert.ok(options.HostConfig.Binds.some((b) => b.endsWith(':/world-0:ro')));
    return { start: async () => started(), wait: () => wait, remove: async () => {} };
  };
  assert.equal((await put({ ...settings, public: true })).status, 200);
  await startedPromise;
  await fs.mkdir(path.join(folder, 'web/maps/overworld'), { recursive: true });
  await fs.writeFile(path.join(folder, 'web/index.html'), '<head></head>');
  await fs.writeFile(path.join(folder, 'web/maps/overworld/settings.json'), '{}');
  assert.equal((await put({ ...settings, public: false })).status, 200);
  finish({ StatusCode: 0 });
  for (let i = 0; i < 50; i++) {
    const result = await (await fetch(url, { headers })).json();
    if (!result.working) {
      assert.ok(result.updatedAt);
      assert.equal(result.public, false);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal((await fetch(base + '/maps/lagoon/')).status, 404);
  assert.equal((await fetch(base + '/maps/lagoon/', { headers })).status, 200);
});

test('BlueMap progress follows the latest selected dimension', async () => {
  const {parseProgress} = await import('../src/server/maps.js');
  const log = "updating map 'overworld': 0.395% (ETA: 15 hours)\nupdating map 'nether': 21% (ETA: 1 minute)";
  assert.equal(parseProgress(log, ['minecraft:the_nether']), 'Nether · 21 % · ≈ 1 min');
  assert.equal(parseProgress(log, ['minecraft:overworld']), undefined);
  assert.equal(parseProgress('starting', ['minecraft:overworld']), undefined);
});

test('partial renders keep private access and require the viewer files', async () => {
  const dir = path.join(root, 'partial', '.bluemap');
  const web = path.join(dir, 'web');
  await fs.mkdir(path.join(web, 'maps/overworld'), { recursive: true });
  const url = base + '/maps/partial/';
  await fs.writeFile(path.join(dir, 'map.json'), JSON.stringify({...settings, updatedAt: undefined}));
  assert.equal((await fetch(url)).status, 404);
  assert.equal((await fetch(url, {headers})).status, 503);
  for (const f of ['index.html', 'settings.json', 'maps/overworld/settings.json', 'maps/overworld/textures.json.gz'])
    await fs.writeFile(path.join(web, f), '{}');
  await new Promise(resolve => setTimeout(resolve, 3100));
  assert.equal((await fetch(url, {headers})).status, 200);
  assert.equal((await fetch(url)).status, 404);
});

test('map settings preserve the configured Overworld camera independently of spawn', () => {
  const overworldCenter = {x: 2790, z: 78};
  const result = normalizeMap(settings, [world], {...settings, overworldCenter});
  assert.deepEqual(result.overworldCenter, overworldCenter);
});
