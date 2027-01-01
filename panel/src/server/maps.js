import nbt from 'prismarine-nbt';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { config } from './config.js';
import { docker, resolveHostServersDir, ensureImage } from './docker.js';
import { getServer, listServers, serverStatus, playerList, sendCommand, HttpError } from './servers.js';
import { isAuthenticatedRequest, requireAuth } from './auth.js';
import { hasRunningJob } from './jobs.js';

const image = 'ghcr.io/bluemap-minecraft/bluemap:v5.31';
const folder = (id) => path.join(config.serversDir, id, '.bluemap');
const web = (id) => path.join(folder(id), 'web');
const state = new Map(),
  busy = new Map(),
  views = new Map(),
  positions = new Map();
const renderer = (id) => (process.env.LEGACY_DOCKER_NAMES === 'true' ? 'muchosblock-render-' : 'cactusdock-render-') + id;
const empty = () => ({
  enabled: false,
  public: false,
  players: false,
  dimensions: ['minecraft:overworld'],
  markers: [],
  description: '',
  accepted: false,
});
const key = (d) =>
  d === 'minecraft:overworld'
    ? 'overworld'
    : d === 'minecraft:the_nether'
      ? 'nether'
      : d === 'minecraft:the_end'
        ? 'end'
        : 'dim-' + crypto.createHash('sha256').update(d).digest('hex').slice(0, 16);
const title = (d) =>
  ({ 'minecraft:overworld': 'Overworld', 'minecraft:the_nether': 'Nether', 'minecraft:the_end': 'End' })[d] || d;
async function read(id) {
  try {
    return JSON.parse(await fs.readFile(path.join(folder(id), 'map.json'), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return empty();
    throw e;
  }
}
async function write(id, settings) {
  const root = folder(id);
  await fs.mkdir(root, { recursive: true });
  const file = path.join(root, 'map.json');
  await fs.writeFile(file + '.tmp', JSON.stringify(settings));
  await fs.rename(file + '.tmp', file);
}
async function dimensions(id) {
  const { levelName } = await import('./world.js');
  const level = await levelName(id);
  const data = path.join(config.serversDir, id, 'data');
  const result = [];
  async function add(name, root, rel) {
    const dir = path.join(data, root);
    try {
      if (
        root.includes(':') ||
        (await fs.lstat(dir)).isSymbolicLink() ||
        !(await fs.stat(path.join(dir, rel, 'region'))).isDirectory()
      )
        return;
      result.push({ name, root });
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  await add('minecraft:overworld', level, '');
  for (const [d, suffix, sub] of [
    ['the_nether', '_nether', 'DIM-1'],
    ['the_end', '_the_end', 'DIM1'],
  ]) {
    await add('minecraft:' + d, level, sub);
    if (!result.some((r) => r.name === 'minecraft:' + d)) await add('minecraft:' + d, level + suffix, sub);
  }
  const custom = path.join(data, level, 'dimensions');
  for (const entry of await fs.readdir(custom, { recursive: true, withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory() || entry.name !== 'region') continue;
    const rel = path.relative(custom, entry.parentPath);
    const name = rel.replace('/', ':');
    if (/^[a-z0-9._-]+:[a-z0-9._/-]+$/.test(name) && !result.some((r) => r.name === name))
      await add(name, level, 'dimensions/' + rel);
  }
  return result;
}
export function normalizeMap(input, available, previous = empty()) {
  const enabled = input.enabled === true;
  if (enabled && !previous.accepted && input.accepted !== true)
    throw new HttpError(400, 'Confirm the Minecraft resource download first');
  const selected = [...new Set(Array.isArray(input.dimensions) ? input.dimensions : [])];
  if (enabled && (!selected.length || selected.some((d) => !available.includes(d))))
    throw new HttpError(400, 'Select at least one generated dimension');
  const markers = input.markers || [];
  if (!Array.isArray(markers) || markers.length > 200) throw new HttpError(400, 'Maximum 200 markers');
  return {
    enabled,
    public: enabled && input.public === true,
    players: input.players === true,
    accepted: previous.accepted || input.accepted === true,
    ...(previous.overworldCenter ? { overworldCenter: previous.overworldCenter } : {}),
    description: String(input.description || '')
      .trim()
      .slice(0, 180),
    dimensions: selected.filter((d) => available.includes(d)),
    markers: markers.map((m) => {
      if (
        !m ||
        typeof m.label !== 'string' ||
        !m.label.trim() ||
        m.label.length > 60 ||
        /[<>]/.test(m.label) ||
        !available.includes(m.dimension) ||
        ![m.x, m.y, m.z].every((n) => Number.isFinite(n) && Math.abs(n) <= 30000000)
      )
        throw new HttpError(400, 'Check marker name, dimension and coordinates');
      return { label: m.label.trim(), dimension: m.dimension, x: m.x, y: m.y, z: m.z };
    }),
  };
}
async function running(id) {
  const c = docker.getContainer(renderer(id));
  try {
    const info = await c.inspect();
    if ((info.Config.Labels?.['cactusdock.map'] ?? info.Config.Labels?.['muchosblock.map']) !== id) throw new Error('Renderer name conflict');
    return { c, info };
  } catch (e) {
    if (e.statusCode === 404) return null;
    throw e;
  }
}
async function stop(id) {
  const job = await running(id);
  if (job)
    await job.c.remove({ force: true, v: true }).catch((e) => {
      if (e.statusCode !== 404) throw e;
    });
}
export async function resetMap(id) {
  const old = await read(id);
  if (!old.enabled && !old.updatedAt && !old.accepted) return;
  await saveMap(id, { ...old, enabled: false, public: false, markers: [] }, true);
}
// Serialize short configuration changes with container startup and completion.
// Image downloads and the render itself must never block unpublishing a world.
async function exclusive(id, fn) {
  const task = (busy.get(id) || Promise.resolve()).catch(() => {}).then(fn);
  busy.set(id, task);
  try {
    return await task;
  } finally {
    if (busy.get(id) === task) busy.delete(id);
  }
}
async function saveMap(id, input, reset = false) {
  return exclusive(id, async () => {
    const prev = await read(id);
    const available = input.enabled ? (await dimensions(id)).map((d) => d.name) : prev.dimensions;
    const next = input.enabled ? normalizeMap(input, available, prev) : { ...prev, enabled: false, public: false };
    if (reset) {
      next.markers = [];
      delete next.updatedAt;
    }
    const changed = reset || JSON.stringify(prev.dimensions) !== JSON.stringify(next.dimensions);
    if (!changed) next.updatedAt = prev.updatedAt;
    await write(id, next);
    readiness.delete(id);
    views.delete(id);
    positions.delete(id);
    previews.delete(id);
    if (!next.enabled || changed) {
      state.delete(id);
      await stop(id);
      if (changed) await fs.rm(web(id), { force: true, recursive: true });
    }
    if (next.enabled && (changed || !prev.enabled)) setImmediate(() => queue(id));
  });
}
async function render(id, force, job) {
  await ensureImage(image);
  const container = await exclusive(id, async () => {
    if (state.get(id) !== job) return;
    const server = await getServer(id);
    const settings = await read(id);
    if (!settings.enabled || !settings.accepted) return;
    const existing = await running(id);
    if (existing?.info.State.Running) return existing.c;
    if (existing) await stop(id);
    const dims = await dimensions(id);
    let spawn = { x: 0, z: 0 };
    try {
      const data = nbt.simplify(
        (await nbt.parse(await fs.readFile(path.join(config.serversDir, id, 'data', dims[0].root, 'level.dat'))))
          .parsed,
      ).Data;
      spawn = { x: data.SpawnX ?? data.spawn?.pos?.[0] ?? 0, z: data.SpawnZ ?? data.spawn?.pos?.[2] ?? 0 };
    } catch {
      /* BlueMap can render worlds with no spawn metadata. */
    }
    const host = path.join(await resolveHostServersDir(), id);
    const root = folder(id);
    const binds = [];
    for (const sub of ['config', 'data', 'web']) {
      await fs.mkdir(path.join(root, sub), { recursive: true });
      binds.push(path.join(host, '.bluemap', sub) + ':/app/' + sub);
    }
    const conf = path.join(root, 'config');
    await fs.rm(path.join(conf, 'maps'), { recursive: true, force: true });
    await fs.mkdir(path.join(conf, 'maps'));
    await fs.mkdir(path.join(conf, 'storages'), { recursive: true });
    await fs.writeFile(
      path.join(conf, 'storages/file.conf'),
      'storage-type: file\nroot: "web/maps"\ncompression: gzip\n',
    );
    await fs.writeFile(
      path.join(conf, 'core.conf'),
      'accept-download: true\ndata: "data"\nrender-thread-count: 2\nmetrics: false\nscan-for-mod-resources: true\n',
    );
    await fs.writeFile(
      path.join(conf, 'webapp.conf'),
      'enabled: true\nwebroot: "web"\nupdate-settings-file: true\nuse-cookies: false\n',
    );
    for (const [index, name] of settings.dimensions.entries()) {
      const d = dims.find((x) => x.name === name);
      if (!d) throw new Error('Dimension unavailable: ' + name);
      const mount = '/world-' + index;
      binds.push(path.join(host, 'data', d.root) + ':' + mount + ':ro');
      const map = {
        world: mount,
        dimension: name,
        name: title(name),
        storage: 'file',
        sorting: index,
        'enable-flat-view': true,
        'enable-perspective-view': true,
        'enable-free-flight-view': true,
      };
      if (name === 'minecraft:overworld') map['start-pos'] = settings.overworldCenter ?? spawn;
      if (name !== 'minecraft:overworld') Object.assign(map, { 'ambient-light': 0.6, 'remove-caves-below-y': -10000 });
      if (name === 'minecraft:the_nether') {
        map['sky-color'] = '#290000';
        map['void-color'] = '#150000';
        map['render-mask'] = [{}, { subtract: true, 'min-y': 90, 'max-y': 127 }];
      }
      await fs.writeFile(path.join(conf, 'maps', key(name) + '.conf'), JSON.stringify(map));
    }
    binds.push(path.join(host, 'mods') + ':/mods:ro');

    const cmd = ['-r', '-g', '-s', '-c', '/app/config', '-n', '/mods'];
    if (/^\d+\.\d+(\.\d+)?$/.test(server.version)) cmd.push('-v', server.version);
    if (force) cmd.push('-f');
    const c = await docker.createContainer({
      Image: image,
      User: process.getuid() + ':' + process.getgid(),
      name: renderer(id),
      Labels: { 'cactusdock.map': id },
      Cmd: cmd,
      Env: ['JAVA_TOOL_OPTIONS=-Xmx2G'],
      HostConfig: {
        Binds: binds,
        NanoCpus: 2000000000,
        Memory: 3 * 1024 ** 3,
        CapDrop: ['ALL'],
        CapAdd: process.getuid() === 0 ? ['DAC_OVERRIDE'] : [],
        SecurityOpt: ['no-new-privileges:true'],
        LogConfig: { Type: 'json-file', Config: { 'max-size': '5m', 'max-file': '2' } },
      },
    });
    await c.start();
    return c;
  });
  if (!container) return;
  const result = await container.wait();
  await exclusive(id, async () => {
    if (state.get(id) !== job) return;
    const settings = await read(id);
    if (!settings.enabled || !settings.accepted) return;
    if (result.StatusCode !== 0)
      throw new Error('BlueMap stopped (exit ' + result.StatusCode + '). Check renderer logs and retry.');
    for (const d of settings.dimensions) await fs.access(path.join(web(id), 'maps', key(d), 'settings.json'));
    await fs.access(path.join(web(id), 'index.html'));
    previews.delete(id);
    settings.updatedAt = new Date().toISOString();
    await write(id, settings);
    await container.remove({ v: true }).catch(() => {});
  });
}
function queue(id, force = false) {
  if (state.get(id)?.working) return;
  const job = { working: true, started: Date.now() };
  state.set(id, job);
  render(id, force, job)
    .catch((e) => {
      if (state.get(id) !== job) return;
      job.error = e.message;
      console.error('[maps]', id, e.message);
    })
    .finally(() => {
      job.working = false;
      job.finished = Date.now();
    });
}
export function startMaps() {
  const tick = async () => {
    for (const s of await listServers()) {
      const m = await read(s.id).catch((e) => {
        console.warn('[maps]', s.id, e.message);
        return empty();
      });
      if (!m.enabled || !m.accepted || hasRunningJob(s.id)) continue;
      const last = state.get(s.id)?.finished || Date.parse(m.updatedAt) || 0;
      if (Date.now() - last >= 300000) queue(s.id);
    }
  };
  const run = () => tick().catch((e) => console.warn('[maps]', e.message));
  setTimeout(run, 5000).unref();
  setInterval(run, 30000).unref();
}

export function parsePositions(pos, dim, users, selected) {
  const result = [];
  const dimensions = new Map(
    [...dim.matchAll(/([A-Za-z0-9_]{1,16}) has the following entity data: "([a-z0-9._:/-]+)"/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );
  for (const [, name, xyz] of pos.matchAll(/([A-Za-z0-9_]{1,16}) has the following entity data: \[([^\]]+)\]/g)) {
    const [x, y, z] = xyz.split(',').map((n) => Number(n.trim().replace(/[dDfF]$/, '')));
    const dimension = dimensions.get(name);
    if (!selected.includes(dimension) || ![x, y, z].every(Number.isFinite)) continue;
    const uuid = users.find((u) => u.name === name)?.uuid;
    result.push({
      name,
      dimension,
      uuid: /^[0-9a-f-]{36}$/i.test(uuid) ? uuid : crypto.createHash('sha256').update(name).digest('hex').slice(0, 32),
      position: { x, y, z },
    });
  }
  return result;
}
function memo(store, id, ttl, load) {
  const old = store.get(id);
  if (old && old.until > Date.now()) return old.promise;
  const entry = {
    until: Infinity,
    promise: load().finally(() => {
      entry.until = Date.now() + ttl;
    }),
  };
  store.set(id, entry);
  return entry.promise;
}
async function status(s) {
  return memo(views, s.id, 10000, async () => {
    const online = (await serverStatus(s).catch(() => null))?.state === 'online';
    const count = online ? ((await playerList(s.id))?.online ?? null) : null;
    return { online, count };
  });
}
async function live(s, m) {
  if (!m.players) return [];
  return memo(positions, s.id, 3000, async () => {
    const info = await status(s);
    if (!info.online || info.count === 0) return [];
    const [pos, dim, users] = await Promise.all([
      sendCommand(s.id, 'execute as @a run data get entity @s Pos'),
      sendCommand(s.id, 'execute as @a run data get entity @s Dimension'),
      fs
        .readFile(path.join(config.serversDir, s.id, 'data/usercache.json'), 'utf8')
        .then(JSON.parse)
        .catch(() => []),
    ]);
    return parsePositions(pos, dim, users, m.dimensions);
  }).catch(() => []);
}
const heads = new Map();
async function head(uuid) {
  if (heads.size > 256) heads.delete(heads.keys().next().value);
  return memo(heads, uuid, 3600000, async () => {
    const profile = await (
      await fetch('https://sessionserver.mojang.com/session/minecraft/profile/' + uuid.replaceAll('-', ''), {
        signal: AbortSignal.timeout(4500),
      })
    ).json();
    const url = JSON.parse(Buffer.from(profile.properties.find((p) => p.name === 'textures').value, 'base64')).textures
      .SKIN.url;
    if (!/^https?:\/\/textures\.minecraft\.net\/texture\/[a-f0-9]+$/i.test(url)) throw Error();
    const skin = PNG.sync.read(
      Buffer.from(
        await (await fetch(url.replace('http:', 'https:'), { signal: AbortSignal.timeout(4500) })).arrayBuffer(),
      ),
    );
    const icon = new PNG({ width: 8, height: 8 });
    PNG.bitblt(skin, icon, 8, 8, 8, 8, 0, 0);
    for (let i = 0; i < 64; i++) {
      const j = ((8 + Math.floor(i / 8)) * skin.width + 40 + (i % 8)) * 4;
      if (skin.data[j + 3] > 128) skin.data.copy(icon.data, i * 4, j, j + 4);
    }
    return PNG.sync.write(icon);
  });
}
const previews = new Map();
async function preview(id, name) {
  return memo(previews, id, 300000, async () => {
    const root = path.join(web(id), 'maps', key(name));
    const tiles = path.join(root, 'tiles', '1');
    const center = name === 'minecraft:overworld' && (await read(id)).overworldCenter;
    const { startPos: [defaultX, defaultZ] = [0, 0] } = JSON.parse(await fs.readFile(path.join(root, 'settings.json'), 'utf8'));
    const [sx, sz] = center ? [center.x, center.z] : [defaultX, defaultZ];
    const cx = Math.round(sx / 500),
      cz = Math.round(sz / 500);
    let canvas;
    for (const x of [-1, 0])
      for (const z of [-1, 0]) {
        const file = path.join(tiles, 'x' + (cx + x), 'z' + (cz + z) + '.png');
        const data = await fs.readFile(file).catch(() => null);
        if (!data) continue;
        const tile = PNG.sync.read(data),
          w = tile.width,
          h = tile.height / 2;
        canvas ??= new PNG({ width: w * 2, height: h * 2 });
        PNG.bitblt(tile, canvas, 0, 0, w, h, (x + 1) * w, (z + 1) * h);
      }
    if (!canvas) throw new HttpError(404, 'No preview available');
    const crop = new PNG({ width: 400, height: 240 });
    const left = Math.max(0, Math.min(canvas.width - crop.width, canvas.width / 2 + sx - cx * 500 - crop.width / 2));
    const top = Math.max(0, Math.min(canvas.height - crop.height, canvas.height / 2 + sz - cz * 500 - crop.height / 2));
    PNG.bitblt(canvas, crop, left, top, crop.width, crop.height, 0, 0);
    return PNG.sync.write(crop);
  });
}
function visible(m, req) {
  return m.enabled && (m.public || isAuthenticatedRequest(req));
}
const readiness = new Map();
async function ready(id, m) {
  if (m.updatedAt) return true;
  if (!m.enabled || !m.accepted || !m.dimensions.length) return false;
  return memo(readiness, id, 3000, async () => {
    try {
      const files = ['index.html', 'settings.json', ...m.dimensions.flatMap(d =>
        ['settings.json', 'textures.json.gz'].map(f => 'maps/' + key(d) + '/' + f))];
      await Promise.all(files.map(f => fs.access(path.join(web(id), f))));
      return true;
    } catch { return false; }
  });
}
export function parseProgress(log, dimensions) {
  const match = [...log.matchAll(/updating map '([^']+)': ([\d.]+)%\s*\(ETA: ([^\r\n)]+)\)/g)].pop();
  const dim = match && dimensions.find(d => key(d) === match[1]);
  if (!dim || !(Number(match[2]) <= 100)) return;
  const eta = match[3].replace(/hours?/g, 'h').replace(/minutes?/g, 'min').replace(/seconds?/g, 's').replace(/days?/g, 'j');
  return title(dim) + ' · ' + match[2].replace('.', ',') + ' % · ≈ ' + eta;
}
async function renderInfo(id, m) {
  const job = state.get(id);
  let progress;
  if (job?.working) {
    job.cache ??= new Map();
    progress = await memo(job.cache, id, 8000, async () => {
      const logs = await docker.getContainer(renderer(id)).logs({stdout:true, stderr:true, tail:20, since:Math.floor(Date.now()/1000)-60});
      return parseProgress(logs.toString(), m.dimensions);
    }).catch(() => undefined);
  }
  return { ready: await ready(id, m), progress };
}
async function card(s, m) {
  return {
    id: s.id,
    name: s.name,
    version: s.version,
    type: s.type,
    description: m.description,
    updatedAt: m.updatedAt,
    ...(await renderInfo(s.id, m)),
    dimensions: m.dimensions.map((d) => ({ id: key(d), name: title(d) })),
    ...(await status(s)),
  };
}
async function admin(id) {
  const available = (await dimensions(id)).map((d) => d.name);
  return exclusive(id, async () => {
    const m = await read(id);
    const job = state.get(id);
    return { ...m, ...(await renderInfo(id, m)), available, working: !!job?.working, error: job?.error };
  });
}
export function attachMaps(api, wrap) {
  api.get(
    '/public/maps',
    wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const list = await Promise.all(
        (await listServers()).map(async (s) => {
          const m = await read(s.id).catch(() => empty());
          if (m.enabled && m.public) return card(s, m);
        }),
      );
      res.json(list.filter(Boolean));
    }),
  );
  api.get(
    '/servers/:id/map',
    requireAuth,
    wrap(async (req, res) => {
      const s = await getServer(req.params.id);
      res.json(await admin(s.id));
    }),
  );
  api.put(
    '/servers/:id/map',
    requireAuth,
    wrap(async (req, res) => {
      const s = await getServer(req.params.id);
      if (typeof req.body?.enabled !== 'boolean') throw new HttpError(400, 'Missing map settings');
      if (req.body.enabled && hasRunningJob(s.id)) {
        const previous = await read(s.id);
        // Keep revocation available even during a long backup.
        if (!previous.enabled || req.body.public || !previous.public)
          throw new HttpError(409, 'Wait for the current server task');
        req.body = { ...previous, public: false };
      }
      await saveMap(s.id, req.body);
      res.json(await admin(s.id));
    }),
  );
  api.post(
    '/servers/:id/map/render',
    requireAuth,
    wrap(async (req, res) => {
      const s = await getServer(req.params.id);
      if (!(await read(s.id)).enabled || hasRunningJob(s.id) || state.get(s.id)?.working)
        throw new HttpError(409, 'Map disabled or busy');
      queue(s.id, true);
      res.status(202).json(await admin(s.id));
    }),
  );
}
export function mapFiles(app) {
  app.get(/^\/maps\/([a-z0-9-]+)$/, (req, res) => res.redirect('/maps/' + req.params[0] + '/'));
  app.get('/maps/:id/*', async (req, res) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    try {
      const id = req.params.id,
        file = req.params[0];
      if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) return res.sendStatus(404);
      const m = await read(id);
      if (!visible(m, req)) return res.sendStatus(404);
      if (file === 'info.json') {
        const server = await getServer(id);
        return res.json({
          ...(await card(server, m)),
          showPlayers: m.players,
          markers: m.markers
            .filter((a) => m.dimensions.includes(a.dimension))
            .map((a) => ({ ...a, dimension: key(a.dimension) })),
          players: (await live(server, m)).map((a) => ({ ...a, dimension: key(a.dimension) })),
        });
      }
      if (!(await ready(id, m))) return res.status(503).send('Premier rendu en cours. Revenez dans quelques minutes.');
      if (file === 'preview.png') return res.type('png').send(await preview(id, m.dimensions[0]));
      if (!file) {
        const html = (await fs.readFile(path.join(web(id), 'index.html'), 'utf8'))
          .replace(/<link rel="manifest"[^>]*>/, '')
          .replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="/favicon.svg">')
          .replace('index,nofollow', 'noindex,nofollow')
          .replace('#006EDE', '#000000');
        return res
          .type('html')
          .send(
            html
              .replace('<title>BlueMap</title>', '<title>Dynamic Maps · CactusDock</title>')
              .replace(
                '</head>',
                '<link rel="stylesheet" href="/map-view.css"><script defer src="/map-view-live.js"></script></head>',
              ),
          );
      }
      if (file === 'settings.json') {
        const settings = JSON.parse(await fs.readFile(path.join(web(id), file), 'utf8'));
        return res.json({ ...settings, maps: m.dimensions.map(key), scripts: [], styles: [], useCookies: false });
      }
      const send = (relative) =>
        res.sendFile(relative, { root: web(id), cacheControl: false }, (err) => {
          if (err && !res.headersSent) res.sendStatus(404);
        });
      if (/^(assets|lang)\/[\w.-]+\.(js|css|woff2?|ttf|svg|png|json|webmanifest|conf)$/.test(file)) return send(file);
      const match = file.match(/^maps\/([\w-]+)\/(.+)$/);
      const dim = match && m.dimensions.find((d) => key(d) === match[1]);
      if (!dim) return res.sendStatus(404);
      const resource = match[2];
      if (resource === 'live/sse') return res.sendStatus(204);
      if (resource === 'live/players.json')
        return res.json({
          players: m.players ? (await live(await getServer(id), m)).filter((p) => p.dimension === dim) : [],
        });
      if (resource === 'live/markers.json') {
        const markers = {};
        m.markers.forEach((a, i) => {
          if (a.dimension === dim)
            markers['pin' + i] = {
              type: 'poi',
              classes: [],
              label: a.label,
              position: { x: a.x, y: a.y, z: a.z },
              icon: 'assets/poi.svg',
              anchor: { x: 25, y: 45 },
            };
        });
        return res.json({ places: { label: 'Lieux', markers } });
      }
      const avatar = resource.match(/^assets\/playerheads\/([\da-f-]+)\.png$/i);
      if (avatar && (await live(await getServer(id), m)).some((p) => p.dimension === dim && p.uuid === avatar[1])) {
        const png = await head(avatar[1]).catch(() => null);
        if (png) return res.type('png').send(png);
        return send('assets/steve.png');
      }
      if (resource === 'settings.json' && dim === 'minecraft:overworld' && m.overworldCenter) {
        const settings = JSON.parse(await fs.readFile(path.join(web(id), file), 'utf8'));
        const { x, z } = m.overworldCenter;
        return res.json({ ...settings, startPos: [x, z] });
      }
      if (resource === 'settings.json' || /^tiles\/[\dxz/-]+\.png$/.test(resource)) return send(file);
      if (resource === 'textures.json' || /^tiles\/[\dxz/-]+\.prbm$/.test(resource)) {
        const compressed = file + '.gz';
        await fs.access(path.join(web(id), compressed));
        res.set('Content-Encoding', 'gzip').type(resource === 'textures.json' ? 'json' : 'application/octet-stream');
        return send(compressed);
      }
      res.sendStatus(404);
    } catch {
      if (!res.headersSent) res.sendStatus(404);
    }
  });
}
