import { dailyDate, expiredBackups, localDay } from './retention.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { recover, snapshot, savingAlert } from './saving.js';
import { download, syncBackup, driveStatus, exclusive } from './drive.js';
import { zipEntries } from './archive.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { HttpError, getServer, listServers, sendCommand, serverStatus, updateServer } from './servers.js';
import { dirSize, exists, unzipTo, zipDirs, zipStream } from './archive.js';
import { createJob, hasRunningJob } from './jobs.js';

const BACKUP_NAME_RE = /^[\w.\- ]{1,80}$/;
const DIMENSION_SUFFIXES = ['', '_nether', '_the_end'];

export const LEVEL_TYPES = [
  { id: 'minecraft:normal', label: 'Default' },
  { id: 'minecraft:flat', label: 'Superflat' },
  { id: 'minecraft:large_biomes', label: 'Large biomes' },
  { id: 'minecraft:amplified', label: 'Amplified' },
  { id: 'minecraft:single_biome_surface', label: 'Single biome' },
];

function dataDir(id) {
  return path.join(config.serversDir, id, 'data');
}
function backupsDir(id) {
  return path.join(config.serversDir, id, 'backups');
}
function tmpDir(id) {
  return path.join(config.serversDir, id, '.tmp');
}

export async function levelName(id) {
  try {
    const props = await fs.readFile(path.join(dataDir(id), 'server.properties'), 'utf8');
    const m = props.match(/^level-name=(.*)$/m);
    if (m && m[1].trim()) {
      const name = m[1].trim();
      if (/[/\\]/.test(name) || name === '.' || name === '..') throw new HttpError(400, 'Invalid level name');
      return name;
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return 'world';
}

/** Existing world directories (overworld + Paper-style dimension folders). */
export async function worldDirs(id) {
  const level = await levelName(id);
  const out = [];
  for (const suffix of DIMENSION_SUFFIXES) {
    const name = `${level}${suffix}`;
    if (await exists(path.join(dataDir(id), name))) out.push(name);
  }
  return out;
}

async function assertOffline(id) {
  const server = await getServer(id);
  const status = await serverStatus(server);
  if (status.state !== 'offline') throw new HttpError(409, 'Stop the server first');
  return server;
}

export async function worldInfo(id) {
  const server = await getServer(id);
  const level = await levelName(id);
  const dirs = await worldDirs(id);
  const worldPath = path.join(dataDir(id), level);
  let size = 0;
  let modifiedAt = null;
  if (dirs.length) {
    for (const d of dirs) size += await dirSize(path.join(dataDir(id), d));
    try {
      modifiedAt = (await fs.stat(path.join(worldPath, 'level.dat'))).mtime.toISOString();
    } catch {
      /* ignore */
    }
  }
  let liveSeed = null;
  const status = await serverStatus(server);
  if (status.state === 'online') {
    const out = await sendCommand(id, 'seed').catch(() => '');
    const m = out.match(/-?\d{4,}/);
    if (m) liveSeed = m[0];
  }
  return {
    levelName: level,
    exists: dirs.length > 0,
    dirs,
    size,
    modifiedAt,
    liveSeed,
    configuredSeed: server.seed,
    levelType: server.levelType || 'minecraft:normal',
    levelTypes: LEVEL_TYPES,
    backups: server.backups,
    running: status.state !== 'offline',
  };
}

/* ------------------------------ Install / replace ------------------------------ */

/** Finds the folder containing level.dat inside an extracted archive (root or one level deep). */
async function findWorldRoot(extractDir) {
  if (await exists(path.join(extractDir, 'level.dat'))) return extractDir;
  const entries = await fs.readdir(extractDir, { withFileTypes: true });
  const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('__MACOSX'));
  for (const d of dirs) {
    if (await exists(path.join(extractDir, d.name, 'level.dat'))) return path.join(extractDir, d.name);
  }
  // one more level (e.g. zip/<packname>/world/level.dat)
  for (const d of dirs) {
    const sub = await fs.readdir(path.join(extractDir, d.name), { withFileTypes: true }).catch(() => []);
    for (const s of sub) {
      if (s.isDirectory() && (await exists(path.join(extractDir, d.name, s.name, 'level.dat'))))
        return path.join(extractDir, d.name, s.name);
    }
  }
  return null;
}

async function removeWorld(id) {
  for (const d of await worldDirs(id)) await fs.rm(path.join(dataDir(id), d), { recursive: true, force: true });
}

/** Installs a world from a zip file into data/<level-name>, keeping dimension folders when present. */
export async function installWorldFromZip(id, zipPath, ctx) {
  const level = await levelName(id);
  const extractDir = path.join(tmpDir(id), `world-${Date.now()}`);
  try {
    ctx?.log('Extracting archive…');
    await unzipTo(zipPath, extractDir);
    const entries = await fs.readdir(extractDir, { recursive: true, withFileTypes: true });
    if (entries.some((entry) => entry.isSymbolicLink()))
      throw new HttpError(400, 'World archive contains a symbolic link');
    const root = (await exists(path.join(extractDir, level, 'level.dat')))
      ? path.join(extractDir, level)
      : await findWorldRoot(extractDir);
    if (!root) throw new HttpError(400, 'No level.dat found in the archive');
    ctx?.log('Replacing current world…');
    await assertOffline(id);
    await (await import('./maps.js')).resetMap(id);
    await fs.mkdir(dataDir(id), { recursive: true });
    const rollback = await fs.mkdtemp(path.join(tmpDir(id), 'previous-'));
    const previous = [],
      installed = [];
    try {
      for (const d of await worldDirs(id)) {
        await fs.rename(path.join(dataDir(id), d), path.join(rollback, d));
        previous.push(d);
      }
      await fs.rename(root, path.join(dataDir(id), level));
      installed.push(level);
      const parent = path.dirname(root);
      const rootName = path.basename(root);
      if (root !== extractDir) {
        for (const suffix of DIMENSION_SUFFIXES.slice(1)) {
          const candidate = path.join(parent, `${rootName}${suffix}`);
          if (await exists(candidate)) {
            await fs.rename(candidate, path.join(dataDir(id), level + suffix));
            installed.push(level + suffix);
          }
        }
      }
    } catch (error) {
      for (const d of installed) await fs.rm(path.join(dataDir(id), d), { recursive: true, force: true });
      for (const d of previous) await fs.rename(path.join(rollback, d), path.join(dataDir(id), d));
      throw error;
    }
    await fs.rm(rollback, { recursive: true, force: true });
    ctx?.log(`World installed as "${level}"`);
    return { levelName: level };
  } finally {
    await fs.rm(extractDir, { recursive: true, force: true });
  }
}

export async function startWorldUpload(id, uploadedPath) {
  await assertOffline(id);
  if (hasRunningJob(id)) throw new HttpError(409, 'Another job is already running for this server');
  return createJob(id, 'world-upload', async (ctx) => {
    try {
      return await installWorldFromZip(id, uploadedPath, ctx);
    } finally {
      await fs.rm(uploadedPath, { force: true });
    }
  });
}

export async function worldDownloadStream(id) {
  await getServer(id);
  const dirs = await worldDirs(id);
  if (dirs.length === 0) throw new HttpError(404, 'No world generated yet');
  return { child: zipStream(dataDir(id), dirs), filename: `${id}-${dirs[0]}-${stamp()}.zip` };
}

export async function regenerateWorld(id, { seed, levelType, backupFirst } = {}) {
  await assertOffline(id);
  if (hasRunningJob(id)) throw new HttpError(409, 'Another job is already running for this server');
  return createJob(id, 'world-regenerate', async (ctx) => {
    const dirs = await worldDirs(id);
    if (backupFirst && dirs.length) {
      ctx.log('Backing up the current world…');
      const backup = await createBackup(id, `before-regen-${stamp()}`, { auto: false });
      if (backup.driveError) ctx.log('Local backup saved. Drive: ' + backup.driveError, 'warn');
    }
    const patch = {};
    if (seed !== undefined) patch.seed = String(seed);
    if (levelType !== undefined) patch.levelType = levelType;
    if (Object.keys(patch).length) await updateServer(id, patch);
    await (await import('./maps.js')).resetMap(id);
    ctx.log('Deleting world folders…');
    await removeWorld(id);
    ctx.log('A fresh world will be generated on next start');
    return { ok: true };
  });
}

/* ------------------------------ Backups ------------------------------ */

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
}

function safeBackupName(name) {
  const n = String(name || '')
    .trim()
    .replace(/\.zip$/i, '');
  if (!BACKUP_NAME_RE.test(n) || n.startsWith('.'))
    throw new HttpError(400, 'Invalid backup name (letters, digits, space, . _ -)');
  return n;
}

export async function listBackups(id) {
  await getServer(id);
  const dir = backupsDir(id);
  await fs.mkdir(dir, { recursive: true });
  const out = [];
  for (const f of await fs.readdir(dir)) {
    if (!f.endsWith('.zip')) continue;
    const st = await fs.stat(path.join(dir, f));
    out.push({
      daily: dailyDate(f.slice(0, -4)),
      name: f.slice(0, -4),
      size: st.size,
      createdAt: st.mtime.toISOString(),
      auto: f.startsWith('auto-'),
    });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const backingUp = new Set();
export async function createBackup(id, name, { auto = false, daily } = {}) {
  if (backingUp.has(id)) throw new HttpError(409, 'Backup already running');
  backingUp.add(id);
  try {
    const server = await getServer(id);
    const dirs = await worldDirs(id);
    if (!dirs.length) throw new HttpError(404, 'No world to back up');
    const finalName = safeBackupName(daily ? 'daily-' + daily : name || (auto ? 'auto-' : 'manual-') + stamp());
    if (dailyDate(finalName) !== daily) throw new HttpError(400, 'Reserved daily backup name');
    if (daily && (await listBackups(id)).some((b) => b.daily === daily))
      throw new HttpError(409, 'Daily backup already exists');
    const dir = backupsDir(id);
    await fs.mkdir(dir, { recursive: true });
    const dest = path.join(dir, finalName + '.zip');
    if (await exists(dest)) throw new HttpError(409, 'Backup name already exists');
    const { state } = await serverStatus(server);
    if (!['online', 'offline'].includes(state)) throw new HttpError(409, 'Wait until the server is ready or stopped');
    await fs.mkdir(tmpDir(id), { recursive: true });
    const temp = await fs.mkdtemp(path.join(tmpDir(id), 'snapshot-'));
    const zip = path.join(temp, 'world.zip');
    try {
      const write = () => zipDirs(dataDir(id), dirs, zip);
      if (state === 'online') await snapshot(id, write);
      else await write();
      await validateWorld(zip);
      await fs.link(zip, dest);
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
    const st = await fs.stat(dest);
    const backup = { daily, name: finalName, size: st.size, createdAt: st.mtime.toISOString(), auto };
    for (const old of expiredBackups(await listBackups(id))) await fs.unlink(path.join(dir, old.name + '.zip'));
    try {
      await syncBackup(id, dest, backup);
    } catch (err) {
      backup.driveError = err.message;
      console.warn('[Drive]', id, err.message);
    }
    return backup;
  } finally {
    backingUp.delete(id);
  }
}

export async function validateWorld(zip) {
  await promisify(execFile)('unzip', ['-tqq', zip]);
  const entries = await zipEntries(zip);
  if (
    !entries.some((e) => /^[^/]+\/level\.dat$/.test(e)) ||
    entries.some((e) => e.startsWith('/') || e.split(/[\\/]/).includes('..'))
  ) {
    throw new Error('Invalid world archive');
  }
}

export async function driveJob(id, value, restore) {
  if (restore) await assertOffline(id);
  else await getServer(id);
  if (hasRunningJob(id)) throw new HttpError(409, 'Server busy');
  return createJob(id, restore ? 'backup-restore' : 'drive-upload', async (ctx) => {
    if (!restore) {
      const file = await backupPath(id, value);
      const backup = (await listBackups(id)).find((b) => b.name === value);
      if (!backup || !(await driveStatus(id)).connected) throw new Error('Check backup and Drive connection');
      await validateWorld(file);
      return syncBackup(id, file, backup);
    }
    return exclusive(id, async () => {
      await fs.mkdir(tmpDir(id), { recursive: true });
      const dir = await fs.mkdtemp(path.join(tmpDir(id), 'drive-'));
      try {
        const file = path.join(dir, 'download.zip');
        ctx.log('Downloading and verifying Drive backup…');
        await download(id, value, file);
        await validateWorld(file);
        await assertOffline(id);
        return await installWorldFromZip(id, file, ctx);
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    });
  });
}

export async function renameBackup(id, name, newName) {
  await getServer(id);
  const from = path.join(backupsDir(id), `${safeBackupName(name)}.zip`);
  const daily = dailyDate(safeBackupName(name));
  let target = safeBackupName(newName);
  if (daily && !dailyDate(target)) target = safeBackupName('daily-' + daily + '--' + target);
  if (dailyDate(target) !== daily) throw new HttpError(400, 'The daily backup date cannot be changed');
  const to = path.join(backupsDir(id), target + '.zip');
  if (!(await exists(from))) throw new HttpError(404, 'Backup not found');
  if (await exists(to)) throw new HttpError(409, 'A backup with this name already exists');
  await fs.rename(from, to);
  return { name: target };
}

export async function deleteBackup(id, name) {
  await getServer(id);
  await fs.rm(path.join(backupsDir(id), `${safeBackupName(name)}.zip`), { force: true });
}

export async function backupPath(id, name) {
  await getServer(id);
  const p = path.join(backupsDir(id), `${safeBackupName(name)}.zip`);
  if (!(await exists(p))) throw new HttpError(404, 'Backup not found');
  return p;
}

export async function restoreBackup(id, name) {
  await assertOffline(id);
  if (hasRunningJob(id)) throw new HttpError(409, 'Another job is already running for this server');
  const zipPath = await backupPath(id, name);
  if (hasRunningJob(id)) throw new HttpError(409, 'Server busy');
  return createJob(id, 'backup-restore', async (ctx) => {
    ctx.log(`Restoring backup "${name}"…`);
    await validateWorld(zipPath);
    return installWorldFromZip(id, zipPath, ctx);
  });
}

export async function startManualBackup(id, name) {
  if (hasRunningJob(id)) throw new HttpError(409, 'A backup is already in progress');
  return createJob(id, 'backup', async (ctx) => {
    ctx.log('Creating backup…');
    const b = await createBackup(id, name, { auto: false });
    ctx.log(`Backup "${b.name}" created (${Math.round(b.size / 1024 / 1024)} MB)`);
    if (b.driveError) ctx.log('Local backup saved. Drive: ' + b.driveError, 'warn');
    return b;
  });
}

/* ------------------------------ Scheduler ------------------------------ */

const lastAuto = new Map();
const lastDaily = new Map();

async function tick() {
  let servers = [];
  try {
    servers = await listServers();
  } catch {
    return;
  }
  for (const s of servers) {
    if (await savingAlert(s.id)) {
      try {
        if ((await serverStatus(s)).state === 'online') await recover(s.id);
      } catch (err) {
        console.error('[saving]', s.id, err.message);
      }
      continue;
    }
    const cfg = s.backups || {};
    if (!cfg.enabled || !(Number(cfg.intervalMinutes) > 0)) continue;
    if (hasRunningJob(s.id)) continue;
    try {
      const status = await serverStatus(s);
      if (status.state !== 'online') continue;
      const { date, midnight } = localDay();
      if (midnight && lastDaily.get(s.id) !== date) {
        const existsToday = (await listBackups(s.id)).some((b) => b.daily === date);
        if (existsToday) lastDaily.set(s.id, date);
        else {
          if (hasRunningJob(s.id)) continue;
          createJob(s.id, 'backup', async (ctx) => {
            try {
              const b = await createBackup(s.id, null, { daily: date });
              lastDaily.set(s.id, date);
              ctx.log('Created ' + b.name);
              console.log('[backups]', s.id, b.name);
            } catch (err) {
              console.error('[daily]', s.id, err.message);
              throw err;
            }
          });
          continue;
        }
      }
      let last = lastAuto.get(s.id);
      if (last === undefined) {
        const newest = (await listBackups(s.id)).find((b) => b.auto);
        last = newest ? new Date(newest.createdAt).getTime() : 0;
        lastAuto.set(s.id, last);
      }
      if (Date.now() - last < Number(cfg.intervalMinutes) * 60000) continue;
      if (hasRunningJob(s.id)) continue;
      createJob(s.id, 'backup', async (ctx) => {
        const b = await createBackup(s.id, null, { auto: true }).catch((err) => {
          console.error('[backups]', s.id, err.message);
          throw err;
        });
        lastAuto.set(s.id, Date.now());
        ctx.log('Created ' + b.name);
        console.log('[backups]', s.id, b.name);
      });
    } catch (err) {
      console.warn(`[backups] ${s.id}: ${err.message}`);
    }
  }
}

export function startBackupScheduler() {
  const run = () => tick().catch(console.error);
  setTimeout(run, 15000).unref();
  function schedule() {
    setTimeout(
      () => {
        schedule();
        run();
      },
      60000 - (Date.now() % 60000),
    ).unref();
  }
  schedule();
}
