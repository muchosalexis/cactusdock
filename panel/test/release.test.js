import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { buildEnv, startServer } from '../src/server/servers.js';
import { unzipTo, zipDirs } from '../src/server/archive.js';

test('a server cannot override the installation EULA choice', async () => {
  delete process.env.MINECRAFT_EULA;
  const server = { ops: [], whitelist: [], extraEnv: { EULA: 'TRUE' } };
  assert.equal(buildEnv(server).EULA, 'FALSE');
  await assert.rejects(startServer('test'), /MINECRAFT_EULA/);
  process.env.MINECRAFT_EULA = 'true';
  assert.equal(buildEnv(server).EULA, 'TRUE');
});

test('world and modpack extraction rejects symlinks before writing', async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mb-archive-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  await fs.symlink('target', path.join(temp, 'link'));
  const zip = path.join(temp, 'test.zip');
  await zipDirs(temp, ['link'], zip);
  const dest = path.join(temp, 'out');
  await assert.rejects(unzipTo(zip, dest), /symbolic link/);
  await assert.rejects(fs.stat(dest), { code: 'ENOENT' });
});
