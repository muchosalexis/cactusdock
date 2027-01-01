import { resolveNeo, legacyUrl } from './neoforge.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import {
  demux,
  docker,
  ensureImage,
  ensureNetwork,
  findContainer,
  resolveHostServersDir,
  usedHostPorts,
} from './docker.js';

export const SERVER_TYPES = ['VANILLA', 'PAPER', 'PURPUR', 'FABRIC', 'FORGE', 'NEOFORGE'];
export const MODDED_TYPES = ['FABRIC', 'FORGE', 'NEOFORGE'];
const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'];
const GAMEMODES = ['survival', 'creative', 'adventure', 'spectator'];
const MEMORY_RE = /^\d+(M|G)$/i;
const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const LEVEL_TYPES = [
  'minecraft:normal',
  'minecraft:flat',
  'minecraft:large_biomes',
  'minecraft:amplified',
  'minecraft:single_biome_surface',
];

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ----------------------------- Registre ----------------------------- */

function serverDir(id) {
  return path.join(config.serversDir, id);
}

async function readServerFile(id) {
  const raw = await fs.readFile(path.join(serverDir(id), 'server.json'), 'utf8');
  return JSON.parse(raw);
}

async function writeServerFile(server) {
  const dest = path.join(serverDir(server.id), 'server.json');
  const temp = dest + '.' + crypto.randomUUID() + '.tmp';
  await fs.writeFile(temp, JSON.stringify(server, null, 2) + '\n');
  await fs.rename(temp, dest);
}

export async function listServers() {
  await fs.mkdir(config.serversDir, { recursive: true });
  const entries = await fs.readdir(config.serversDir, { withFileTypes: true });
  const servers = [];
  for (const e of entries) {
    if (!e.isDirectory() || !ID_RE.test(e.name)) continue;
    try {
      const server = await readServerFile(e.name);
      if (server.id === e.name) servers.push(withDefaults(server));
    } catch {
      /* folder without server.json: ignored */
    }
  }
  return servers.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function withDefaults(server) {
  return {
    levelType: 'minecraft:normal',
    ...server,
    backups: { enabled: false, intervalMinutes: 60, ...server.backups, maxCount: 5 },
  };
}

export async function getServer(id) {
  if (!ID_RE.test(id)) throw new HttpError(400, 'Invalid identifier');
  try {
    return withDefaults(await readServerFile(id));
  } catch {
    throw new HttpError(404, 'Server not found');
  }
}

export function slugify(name) {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function normalizeList(v) {
  if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
  if (typeof v === 'string')
    return v
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  return [];
}

function validate(input, existing) {
  const s = { ...existing };
  if (input.name !== undefined) {
    const name = String(input.name).trim();
    if (name.length < 2 || name.length > 60) throw new HttpError(400, 'Name must be 2 to 60 characters');
    s.name = name;
  }
  if (input.type !== undefined) {
    const type = String(input.type).toUpperCase();
    if (!SERVER_TYPES.includes(type)) throw new HttpError(400, 'Unknown server type');
    s.type = type;
  }
  if (input.version !== undefined) {
    const version = String(input.version).trim();
    if (!/^(\d+\.\d+(\.\d+)?|LATEST|SNAPSHOT)$/i.test(version))
      throw new HttpError(400, 'Invalid version (e.g. 1.21.1)');
    s.version = version;
  }
  if (input.loaderVersion !== undefined) s.loaderVersion = String(input.loaderVersion).trim();
  if (input.memory !== undefined) {
    const memory = String(input.memory).trim().toUpperCase();
    if (!MEMORY_RE.test(memory)) throw new HttpError(400, 'Invalid memory (e.g. 4G or 2048M)');
    s.memory = memory;
  }
  if (input.port !== undefined) {
    const port = Number(input.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new HttpError(400, 'Invalid port');
    s.port = port;
  }
  if (input.motd !== undefined) s.motd = String(input.motd).slice(0, 120);
  if (input.difficulty !== undefined) {
    if (!DIFFICULTIES.includes(input.difficulty)) throw new HttpError(400, 'Invalid difficulty');
    s.difficulty = input.difficulty;
  }
  if (input.gamemode !== undefined) {
    if (!GAMEMODES.includes(input.gamemode)) throw new HttpError(400, 'Invalid game mode');
    s.gamemode = input.gamemode;
  }
  if (input.maxPlayers !== undefined) {
    const n = Number(input.maxPlayers);
    if (!Number.isInteger(n) || n < 1 || n > 1000) throw new HttpError(400, 'Invalid max players');
    s.maxPlayers = n;
  }
  if (input.viewDistance !== undefined) {
    const n = Number(input.viewDistance);
    if (!Number.isInteger(n) || n < 3 || n > 32) throw new HttpError(400, 'Invalid view distance (3-32)');
    s.viewDistance = n;
  }
  if (input.spawnProtection !== undefined) {
    const n = Number(input.spawnProtection);
    if (!Number.isInteger(n) || n < 0 || n > 100) throw new HttpError(400, 'Invalid spawn protection');
    s.spawnProtection = n;
  }
  if (input.onlineMode !== undefined) s.onlineMode = Boolean(input.onlineMode);
  if (input.commandBlocks !== undefined) s.commandBlocks = Boolean(input.commandBlocks);
  if (input.whitelistEnabled !== undefined) s.whitelistEnabled = Boolean(input.whitelistEnabled);
  if (input.whitelist !== undefined) s.whitelist = normalizeList(input.whitelist);
  if (input.ops !== undefined) s.ops = normalizeList(input.ops);
  if (input.seed !== undefined) s.seed = String(input.seed).trim().slice(0, 64);
  if (input.levelType !== undefined) {
    if (!LEVEL_TYPES.includes(input.levelType)) throw new HttpError(400, 'Invalid world type');
    s.levelType = input.levelType;
  }
  if (input.backups !== undefined) {
    const b = input.backups || {};
    const intervalMinutes = Number(b.intervalMinutes ?? s.backups?.intervalMinutes ?? 60);
    const maxCount = 5;
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 10080)
      throw new HttpError(400, 'Backup interval must be 5 to 10080 minutes');
    s.backups = { enabled: Boolean(b.enabled ?? s.backups?.enabled ?? false), intervalMinutes, maxCount };
  }
  if (input.extraEnv !== undefined) {
    if (typeof input.extraEnv !== 'object' || input.extraEnv === null) throw new HttpError(400, 'Invalid extraEnv');
    const env = {};
    for (const [k, v] of Object.entries(input.extraEnv)) {
      if (!/^[A-Z_][A-Z0-9_]*$/.test(k)) throw new HttpError(400, `Invalid variable: ${k}`);
      env[k] = String(v);
    }
    s.extraEnv = env;
  }
  if (s.type === 'NEOFORGE') {
    if (s.version === '1.20.1') s.loaderVersion = (s.loaderVersion || '').replace(/^1\.20\.1-/, '');
    const blocked = Object.keys(s.extraEnv || {}).find((k) =>
      /^(TYPE|VERSION|NEOFORGE_VERSION|NEOFORGE_INSTALLER|FORGE_INSTALLER(_URL)?|FORGE_VERSION)$/.test(k),
    );
    if (blocked)
      throw new HttpError(
        400,
        'Configure ' + blocked + ' using the version selectors instead of extra environment variables',
      );
  }
  return s;
}

export async function allocatePort() {
  const used = await usedHostPorts();
  for (const s of await listServers()) used.add(s.port);
  for (let p = 25565; p < 25700; p++) {
    if (!used.has(p)) return p;
  }
  throw new HttpError(409, 'No free port in range 25565-25699');
}

export async function createServer(input) {
  const name = String(input.name || '').trim();
  const id = input.id ? String(input.id) : slugify(name);
  if (!ID_RE.test(id)) throw new HttpError(400, 'Invalid name: could not derive an identifier');
  try {
    await fs.access(serverDir(id));
    throw new HttpError(409, `A server with id "${id}" already exists`);
  } catch (err) {
    if (err instanceof HttpError) throw err;
  }
  const port = input.port ? Number(input.port) : await allocatePort();
  const used = await usedHostPorts();
  const existing = await listServers();
  if (used.has(port) || existing.some((s) => s.port === port)) {
    throw new HttpError(409, `Port ${port} is already in use`);
  }

  const now = new Date().toISOString();
  const defaults = {
    id,
    name,
    type: 'VANILLA',
    version: '1.21.1',
    loaderVersion: '',
    memory: '4G',
    port,
    motd: `${name} — CactusDock`,
    difficulty: 'normal',
    gamemode: 'survival',
    maxPlayers: 20,
    viewDistance: 10,
    onlineMode: true,
    whitelistEnabled: false,
    whitelist: [],
    ops: [],
    seed: '',
    levelType: 'minecraft:normal',
    spawnProtection: 0,
    commandBlocks: true,
    extraEnv: {},
    backups: { enabled: false, intervalMinutes: 60, maxCount: 5 },
    createdAt: now,
    updatedAt: now,
  };
  let server = validate({ ...input, name, port, motd: input.motd || defaults.motd }, defaults);
  if (server.type === 'NEOFORGE') server = await prepareNeo(server);
  await fs.mkdir(serverDir(id));
  await fs.mkdir(path.join(serverDir(id), 'data'), { recursive: true });
  await fs.mkdir(path.join(serverDir(id), 'mods'), { recursive: true });
  await writeServerFile(server);
  return server;
}

async function prepareNeo(server) {
  const resolved = await resolveNeo(server);
  try {
    await ensureImage(config.image + ':java' + resolved.neoJava);
  } catch {
    throw new HttpError(
      503,
      'Cannot obtain the Minecraft Java ' + resolved.neoJava + ' image. Check Docker and retry.',
    );
  }
  return resolved;
}

const updating = new Set();
export function configurationBusy(id) {
  return updating.has(id);
}
export async function updateServer(id, patch, beforeCommit) {
  if (updating.has(id)) throw new HttpError(409, 'Configuration update already running');
  updating.add(id);
  try {
    return await applyUpdate(id, patch, beforeCommit);
  } finally {
    updating.delete(id);
  }
}

async function applyUpdate(id, patch, beforeCommit) {
  const current = await getServer(id);
  if (patch.port !== undefined && Number(patch.port) !== current.port) {
    const used = await usedHostPorts();
    const others = (await listServers()).filter((s) => s.id !== id);
    if (used.has(Number(patch.port)) || others.some((s) => s.port === Number(patch.port))) {
      throw new HttpError(409, `Port ${patch.port} is already in use`);
    }
  }
  const { id: _i, createdAt: _c, ...safePatch } = patch;
  let next = validate(safePatch, current);
  const changedBase = next.version !== current.version || next.type !== current.type;
  if (changedBase && patch.loaderVersion === undefined) next.loaderVersion = '';
  const changed = changedBase || next.loaderVersion !== current.loaderVersion;
  if (next.type !== 'NEOFORGE') delete next.neoJava;
  if ((changed || beforeCommit) && next.type === 'NEOFORGE') next = await prepareNeo(next);
  if (changed || beforeCommit) {
    if ((await serverStatus(current)).state !== 'offline')
      throw new HttpError(409, 'Stop the server before changing Minecraft or the mod loader');
    const { worldDirs, createBackup } = await import('./world.js');
    if (changed && (await worldDirs(id)).length) {
      if (
        next.version !== current.version &&
        (![current.version, next.version].every((v) => /^\d+\.\d+(?:\.\d+)?$/.test(v)) ||
          compareVersion(next.version, current.version) < 0)
      ) {
        throw new HttpError(409, 'Cannot downgrade an existing world or change it to an unverified version');
      }
      await createBackup(id, 'before-version-' + Date.now());
    }
    if (beforeCommit) await beforeCommit(next);
  }
  next.updatedAt = new Date().toISOString();
  await writeServerFile(next);
  return next;
}

export async function deleteServer(id, { purge = false } = {}) {
  const server = await getServer(id);
  await (await import('./maps.js')).resetMap(id);
  const container = await findContainer(containerName(id));
  if (container) {
    try {
      await container.stop({ t: 20 });
    } catch {
      /* already stopped */
    }
    await container.remove({ force: true, v: true });
  }
  if (purge) {
    await fs.rm(serverDir(id), { recursive: true, force: true });
  } else {
    await fs.rename(serverDir(id), path.join(config.serversDir, `.deleted-${id}-${Date.now()}`));
  }
  return server;
}

/* ----------------------------- Conteneur ----------------------------- */

export function containerName(id) {
  return `${config.containerPrefix}${id}`;
}

function compareVersion(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function imageTagFor(version) {
  // LATEST, SNAPSHOT, etc. — follow current release JVM (26.x needs Java 25+)
  if (!/^\d+\.\d+/.test(version)) return 'java25';
  if (compareVersion(version, '26.0') >= 0) return 'java25';
  if (compareVersion(version, '1.20.5') >= 0) return 'java21';
  if (compareVersion(version, '1.17') >= 0) return 'java17';
  return 'java8';
}

export function serverJava(server) {
  return server.type === 'NEOFORGE' && server.neoJava ? server.neoJava : Number(imageTagFor(server.version).slice(4));
}
export async function versionInfo(server) {
  const java = serverJava(server);
  if (server.type !== 'NEOFORGE') return { java };
  const script = await fs.readFile(path.join(serverDir(server.id), 'data', 'run.sh'), 'utf8').catch(() => '');
  const installed = script.match(/net\/neoforged\/(?:neoforge|forge)\/(?:1\.20\.1-)?([0-9.]+(?:-beta)?)\//)?.[1];
  return { java, installed };
}
export function buildEnv(server) {
  const env = {
    TYPE: server.type,
    VERSION: server.version,
    MEMORY: server.memory,
    MOTD: server.motd,
    DIFFICULTY: server.difficulty,
    MODE: server.gamemode,
    MAX_PLAYERS: String(server.maxPlayers),
    VIEW_DISTANCE: String(server.viewDistance),
    ONLINE_MODE: server.onlineMode ? 'TRUE' : 'FALSE',
    SPAWN_PROTECTION: String(server.spawnProtection),
    ENABLE_COMMAND_BLOCK: server.commandBlocks ? 'TRUE' : 'FALSE',
    ENABLE_WHITELIST: server.whitelistEnabled ? 'TRUE' : 'FALSE',
    ENABLE_RCON: 'TRUE',
    USE_AIKAR_FLAGS: 'TRUE',
    // /mods (managed by the panel) is the source of truth: /data/mods is purged before copy on every start
    REMOVE_OLD_MODS: 'TRUE',
    TZ: config.timezone,
    UID: '1000',
    GID: '1000',
  };
  if (server.ops.length) env.OPS = server.ops.join(',');
  if (server.whitelist.length) env.WHITELIST = server.whitelist.join(',');
  if (server.seed) env.SEED = server.seed;
  if (server.levelType && server.levelType !== 'minecraft:normal') env.LEVEL_TYPE = server.levelType;
  if (server.loaderVersion) {
    if (server.type === 'NEOFORGE') {
      if (server.version === '1.20.1') {
        // NeoForged published its legacy installer under the forge artifact.
        env.TYPE = 'FORGE';
        env.FORGE_INSTALLER_URL = legacyUrl(server.loaderVersion);
      } else env.NEOFORGE_VERSION = server.loaderVersion;
    }
    if (server.type === 'FORGE') env.FORGE_VERSION = server.loaderVersion;
    if (server.type === 'FABRIC') env.FABRIC_LOADER_VERSION = server.loaderVersion;
  }
  Object.assign(env, server.extraEnv || {});
  env.EULA = process.env.MINECRAFT_EULA === 'true' ? 'TRUE' : 'FALSE';
  return env;
}

function configHash(server, image, hostDir) {
  const relevant = { env: buildEnv(server), port: server.port, image, hostDir };
  return crypto.createHash('sha1').update(JSON.stringify(relevant)).digest('hex');
}

async function createContainer(server) {
  const hostDir = await resolveHostServersDir();
  const image = `${config.image}:java${serverJava(server)}`;
  await ensureImage(image);
  await ensureNetwork(config.mcNetwork);
  const env = buildEnv(server);
  return docker.createContainer({
    name: containerName(server.id),
    Image: image,
    Env: Object.entries(env).map(([k, v]) => `${k}=${v}`),
    Tty: false,
    OpenStdin: false,
    Labels: {
      'cactusdock.managed': 'true',
      'cactusdock.id': server.id,
      'cactusdock.config-hash': configHash(server, image, hostDir),
    },
    ExposedPorts: { '25565/tcp': {} },
    HostConfig: {
      Binds: [
        `${path.posix.join(hostDir, server.id, 'data')}:/data`,
        `${path.posix.join(hostDir, server.id, 'mods')}:/mods`,
      ],
      PortBindings: { '25565/tcp': [{ HostPort: String(server.port) }] },
      RestartPolicy: { Name: 'unless-stopped' },
      NetworkMode: config.mcNetwork,
    },
    NetworkingConfig: { EndpointsConfig: { [config.mcNetwork]: {} } },
  });
}

/** Returns the server container, (re)creating it when missing or when its config changed. */
export async function ensureContainer(server) {
  const hostDir = await resolveHostServersDir();
  const image = `${config.image}:java${serverJava(server)}`;
  const expected = configHash(server, image, hostDir);
  let container = await findContainer(containerName(server.id));
  if (container) {
    const info = await container.inspect();
    const current = (info.Config?.Labels?.['cactusdock.config-hash'] ?? info.Config?.Labels?.['muchosblock.config-hash']);
    if (current === expected) return container;
    if (info.State?.Running) {
      throw new HttpError(409, 'Configuration changed: stop the server to apply the changes');
    }
    await ensureImage(image);
    await container.remove({ v: false, force: true });
  }
  container = await createContainer(server);
  return container;
}

export async function startServer(id) {
  if (process.env.MINECRAFT_EULA !== 'true')
    throw new HttpError(409, 'Read https://aka.ms/MinecraftEULA and set MINECRAFT_EULA=true to accept before starting Minecraft.');
  if (updating.has(id)) throw new HttpError(409, 'Configuration update already running');
  updating.add(id);
  try {
    return await launch(id);
  } finally {
    updating.delete(id);
  }
}

async function launch(id) {
  const server = await getServer(id);
  if (server.type === 'NEOFORGE') {
    const checked = await resolveNeo(server);
    if (serverJava(server) !== checked.neoJava) throw new HttpError(409, 'The configured Java runtime is incompatible');
  }
  const container = await ensureContainer(server);
  const info = await container.inspect();
  if (info.State?.Running) return { ok: true, already: true };
  await container.start();
  return { ok: true };
}

export async function stopServer(id) {
  const container = await findContainer(containerName(id));
  if (!container) return { ok: true, already: true };
  const info = await container.inspect();
  if (!info.State?.Running) return { ok: true, already: true };
  await container.stop({ t: 60 });
  return { ok: true };
}

export async function killServer(id) {
  const container = await findContainer(containerName(id));
  if (!container) return { ok: true };
  try {
    await container.kill();
  } catch {
    /* already stopped */
  }
  return { ok: true };
}

export async function restartServer(id) {
  await stopServer(id);
  return startServer(id);
}

export function stateFromInspect(info) {
  if (!info) return 'offline';
  const st = info.State || {};
  if (st.Running) {
    const health = st.Health?.Status;
    if (health === 'healthy') return 'online';
    if (health === 'unhealthy') return 'unhealthy';
    return 'starting';
  }
  if (st.Status === 'restarting') return 'starting';
  return 'offline';
}

export async function serverStatus(server) {
  const container = await findContainer(containerName(server.id));
  if (!container) {
    return { containerName: containerName(server.id), state: 'offline', containerExists: false, startedAt: null, configDirty: false };
  }
  const info = await container.inspect();
  const hostDir = await resolveHostServersDir();
  const image = `${config.image}:java${serverJava(server)}`;
  const dirty = (info.Config?.Labels?.['cactusdock.config-hash'] ?? info.Config?.Labels?.['muchosblock.config-hash']) !== configHash(server, image, hostDir);
  return {
    containerName: containerName(server.id),
    state: stateFromInspect(info),
    containerExists: true,
    startedAt: info.State?.Running ? info.State.StartedAt : null,
    exitCode: info.State?.Running ? null : info.State?.ExitCode,
    configDirty: dirty,
  };
}

export async function serverStats(server) {
  const container = await findContainer(containerName(server.id));
  if (!container) return null;
  try {
    const s = await container.stats({ stream: false });
    const cpuDelta = s.cpu_stats.cpu_usage.total_usage - s.precpu_stats.cpu_usage.total_usage;
    const sysDelta = s.cpu_stats.system_cpu_usage - s.precpu_stats.system_cpu_usage;
    const cpus = s.cpu_stats.online_cpus || s.cpu_stats.cpu_usage.percpu_usage?.length || 1;
    const cpuPercent = sysDelta > 0 && cpuDelta > 0 ? (cpuDelta / sysDelta) * cpus * 100 : 0;
    const cache = s.memory_stats.stats?.inactive_file || s.memory_stats.stats?.cache || 0;
    const memUsage = Math.max(0, (s.memory_stats.usage || 0) - cache);
    return {
      cpuPercent: Math.round(cpuPercent * 10) / 10,
      memUsage,
      memLimit: s.memory_stats.limit || 0,
    };
  } catch {
    return null;
  }
}

/** Runs a command through rcon-cli inside the container and returns its output. */
export async function sendCommand(id, command) {
  const container = await findContainer(containerName(id));
  if (!container) throw new HttpError(409, 'Server is stopped');
  const info = await container.inspect();
  if (!info.State?.Running) throw new HttpError(409, 'Server is stopped');
  const exec = await container.exec({
    Cmd: ['rcon-cli', command],
    AttachStdout: true,
    AttachStderr: true,
  });
  const stream = await exec.start({ hijack: true, stdin: false });
  return new Promise((resolve, reject) => {
    let out = '';
    const finish = async () => {
      try {
        const result = await exec.inspect();
        if (result.ExitCode !== 0) throw new Error('RCON command failed');
        resolve(out.replace(ANSI_RE, '').trim());
      } catch (err) {
        reject(err);
      }
    };
    const timer = setTimeout(
      () => {
        reject(new Error('RCON timeout'));
        stream.destroy();
      },
      command === 'save-all flush' ? 120000 : 10000,
    );
    demux(
      stream,
      (chunk) => {
        out += chunk;
      },
      (chunk) => {
        out += chunk;
      },
    );
    stream.on('end', () => {
      clearTimeout(timer);
      finish();
    });
    stream.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

const PLAYER_RE = /There are (\d+) of a max of (\d+) players online:?\s*(.*)/i;

const players = new Map();
export function playerList(id) {
  const cached = players.get(id);
  if (cached && cached.until > Date.now()) return cached.promise;
  const entry = {
    until: Infinity,
    promise: readPlayers(id).finally(() => {
      entry.until = Date.now() + 15000;
    }),
  };
  players.set(id, entry);
  return entry.promise;
}
async function readPlayers(id) {
  try {
    const raw = await sendCommand(id, 'list');
    const clean = raw.replace(/\s+/g, ' ');
    const m = clean.match(PLAYER_RE);
    if (!m) return { online: 0, max: 0, players: [] };
    return {
      online: Number(m[1]),
      max: Number(m[2]),
      players: m[3]
        ? m[3]
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean)
        : [],
    };
  } catch {
    return null;
  }
}
