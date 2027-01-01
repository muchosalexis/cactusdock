import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'neo-tests-'));
Object.assign(process.env, {
  SERVERS_DIR: root,
  PANEL_STATE_DIR: root,
  DRIVE_STATE_DIR: root + '/state',
  HOST_SERVERS_DIR: root,
});
after(() => fs.rm(root, { recursive: true, force: true }));
const { docker } = await import('../src/server/docker.js');
docker.listContainers = async () => [];
docker.listImages = async () => [{}];
const { buildEnv, createServer, updateServer, getServer, serverJava } = await import('../src/server/servers.js');
const { catalog, summary, details, minecraftFor } = await import('../src/server/neoforge.js');
const { zipDirs } = await import('../src/server/archive.js');
const { startModpackImport } = await import('../src/server/modpacks.js');
const { listBackups } = await import('../src/server/world.js');

test('catalog: release intersection, stable priority, beta fallback, JVM and persistent cache', async (t) => {
  const versions = ['26.4', '1.21.1', '1.20.1', '1.19'].map((id) => ({
    id,
    type: 'release',
    url: 'https://test/' + id,
    sha1: id,
  }));
  versions.push({ id: '1.21.2', type: 'snapshot' });
  const xml = (items) => new Response(items.map((v) => '<version>' + v + '</version>').join(''));
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('version_manifest')) return Response.json({ versions });
    if (url.endsWith('/forge/maven-metadata.xml')) return xml(['1.20.1-47.1.106']);
    if (url.endsWith('/neoforge/maven-metadata.xml'))
      return xml(['21.1.8', '21.1.11-beta', '21.1.10', '21.2.1', '26.4.0.4-beta', '26.4.0.9-beta+pre-1']);
    if (url.endsWith('.pom'))
      return new Response(
        '<artifactId>neoform</artifactId><version>' + (url.includes('26.4') ? '26.4' : '1.21.1') + '-1</version>',
      );
    return Response.json({
      javaVersion: { majorVersion: url.endsWith('1.20.1') ? 17 : url.endsWith('1.21.1') ? 21 : 25 },
    });
  });
  const result = await summary(true);
  assert.deepEqual(
    result.versions.map((v) => v.recommended),
    ['26.4.0.4-beta', '21.1.10', '47.1.106'],
  );
  assert.equal(minecraftFor('21.0.167'), '1.21');
  assert.equal(minecraftFor('26.1.2.130'), '26.1.2');
  assert.equal(minecraftFor('26.1.0.0-alpha.1+snapshot-1'), null);
  assert.equal(minecraftFor('21.1.10-beta+pre-1'), null);
  assert.deepEqual((await details('1.21.1')).builds, ['21.1.10', '21.1.8', '21.1.11-beta']);
  await assert.rejects(details('1.19'), /No published/);
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('test offline');
  });
  await assert.rejects(catalog(true), /Cannot refresh/);
  const offline = await import('../src/server/neoforge.js?offline');
  assert.deepEqual(await offline.summary(), result);
});

test('server creation pins correct builds and provides historical NeoForged installer', async () => {
  const original = { name: 'legacy', type: 'NEOFORGE', version: '1.20.1' };
  await assert.rejects(createServer({ ...original, loaderVersion: '21.1.10' }), /incompatible/);
  await assert.rejects(createServer({ ...original, extraEnv: { VERSION: 'LATEST' } }), /selectors/);
  docker.listImages = async () => {
    throw new Error('docker unavailable');
  };
  await assert.rejects(createServer(original), /Java 17 image/);
  docker.listImages = async () => [{}];
  const legacy = await createServer(original);
  assert.equal(serverJava(legacy), 17);
  assert.equal(legacy.loaderVersion, '47.1.106');
  assert.match(
    buildEnv(legacy).FORGE_INSTALLER_URL,
    /net\/neoforged\/forge\/1.20.1-47.1.106\/forge-1.20.1-47.1.106-installer.jar$/,
  );
  const modern = await createServer({ ...original, name: 'modern', version: '26.4' });
  assert.equal(serverJava(modern), 25);
  assert.equal(buildEnv(modern).NEOFORGE_VERSION, '26.4.0.4-beta');
  const old = { ...legacy, loaderVersion: '', version: '1.21.1' };
  delete old.neoJava;
  await fs.writeFile(root + '/legacy/server.json', JSON.stringify(old));
  assert.equal((await updateServer('legacy', { motd: 'hello' })).loaderVersion, '');
});

test('existing world: block running migration and downgrade, require verified backup', async (t) => {
  const dir = root + '/legacy/data/world';
  await fs.mkdir(dir);
  await fs.writeFile(dir + '/level.dat', 'world');
  await assert.rejects(updateServer('legacy', { version: '1.20.1' }), /downgrade/);
  t.mock.method(docker, 'listContainers', async () => [{ Id: 'mock' }]);
  t.mock.method(docker, 'getContainer', () => ({
    inspect: async () => ({ State: { Running: true, Health: { Status: 'healthy' } } }),
  }));
  await assert.rejects(updateServer('legacy', { version: '26.4' }), /Stop the server/);
  t.mock.restoreAll();
  await fs.rename(dir + '/level.dat', dir + '/invalid');
  await assert.rejects(updateServer('legacy', { version: '26.4' }), /Invalid world/);
  assert.equal((await getServer('legacy')).version, '1.21.1');
  await fs.rename(dir + '/invalid', dir + '/level.dat');
  await updateServer('legacy', { version: '26.4' });
  assert.equal((await listBackups('legacy')).length, 1);
  assert.equal((await getServer('legacy')).loaderVersion, '26.4.0.4-beta');
});

test('Modrinth and CurseForge reject mismatches before deleting mods and honor pinned builds', async () => {
  const dir = root + '/packs';
  await fs.mkdir(dir);
  const server = await createServer({ name: 'pack-test', type: 'NEOFORGE', version: '1.21.1' });
  const mod = root + '/pack-test/mods/preserve.jar';
  const run = async (name, manifest) => {
    await fs.writeFile(dir + '/' + name, JSON.stringify(manifest));
    const file = dir + '/pack.zip';
    await zipDirs(dir, [name], file);
    const job = await startModpackImport(server.id, { kind: 'upload', path: file });
    while (job.status === 'running') await new Promise((r) => setTimeout(r, 10));
    return job;
  };
  for (const name of ['manifest.json', 'modrinth.index.json']) {
    await fs.writeFile(mod, 'preserved');
    const manifest = (v) =>
      name === 'manifest.json'
        ? { minecraft: { version: '1.21.1', modLoaders: [{ id: 'neoforge-' + v, primary: true }] }, files: [] }
        : { dependencies: { minecraft: '1.21.1', neoforge: v }, files: [] };
    const bad = await run(name, manifest('26.4.0.4-beta'));
    assert.match(bad.error, /incompatible/);
    assert.equal(await fs.readFile(mod, 'utf8'), 'preserved');
    const good = await run(name, manifest('21.1.8'));
    assert.equal(good.status, 'done', good.error);
    assert.equal((await getServer(server.id)).loaderVersion, '21.1.8');
  }
});
