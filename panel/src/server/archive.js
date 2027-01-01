import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { HttpError } from './servers.js';

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    let stderr = '';
    let stdout = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => {
      // unzip exit code 1 = warnings only
      if (code === 0 || (cmd === 'unzip' && code === 1)) resolve(stdout);
      else reject(new Error(`${cmd} exited with ${code}: ${stderr.trim().slice(0, 400)}`));
    });
  });
}

/** Creates a zip of `entries` (relative to cwd) at `dest`. */
export async function zipDirs(cwd, entries, dest) {
  await fs.rm(dest, { force: true });
  await run('zip', ['-r', '-q', '-y', dest, ...entries], { cwd });
}

/** Extracts `zipFile` into `dest`. */
export async function unzipTo(zipFile, dest) {
  // Inspect the central directory before writing files into the staging area.
  const entries = await zipEntries(zipFile);
  if (entries.some((name) => /^(?:[a-z]:|[/\\])|(?:^|[/\\])\.\.(?:[/\\]|$)/i.test(name)))
    throw new HttpError(400, 'Archive contains an unsafe path');
  const listing = await run('unzip', ['-Z', '-l', zipFile]);
  if (/^l[rwx-]{3}/m.test(listing)) throw new HttpError(400, 'Archive contains a symbolic link');
  await fs.mkdir(dest, { recursive: true });
  await run('unzip', ['-q', '-o', zipFile, '-d', dest]);
}

/** Lists entries of a zip (paths only). */
export async function zipEntries(zipFile) {
  const out = await run('unzip', ['-Z1', zipFile]);
  return out.split('\n').map((s) => s.trim()).filter(Boolean);
}

/** Extracts a single file from the zip and returns its content as string. */
export async function zipReadFile(zipFile, entry) {
  return run('unzip', ['-p', zipFile, entry]);
}

/** Streams a zip of `entries` (relative to cwd) to a writable (e.g. HTTP response). */
export function zipStream(cwd, entries) {
  return spawn('zip', ['-r', '-q', '-y', '-', ...entries], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
}

export async function downloadTo(url, dest, { headers = {}, maxBytes = 2 * 1024 * 1024 * 1024 } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': 'muchosblock-panel/1.0', ...headers }, redirect: 'follow' });
  if (!res.ok || !res.body) throw new HttpError(502, `Download failed (${res.status}) for ${url}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > maxBytes) throw new HttpError(413, 'File too large');
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

export async function dirSize(dir) {
  let total = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) total += await dirSize(p);
      else if (e.isFile()) total += (await fs.stat(p)).size;
    }
  } catch {
    /* missing dir */
  }
  return total;
}

export async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
