import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './servers.js';

const base = 'https://maven.neoforged.net/releases/net/neoforged';
const manifestUrl = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const file = path.join(process.env.PANEL_STATE_DIR || '/var/lib/muchosblock', 'neoforge-v1.json');
const interval = 6 * 3600000;
let cache, pending;

export function minecraftFor(build) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-beta)?$/.exec(build);
  if (!match) return null;
  const [, major, minor, patch, revision] = match;
  if (!revision && ['20', '21'].includes(major)) return '1.' + major + (minor === '0' ? '' : '.' + minor);
  if (revision && Number(major) >= 26) return major + '.' + minor + (patch === '0' ? '' : '.' + patch);
  return null;
}

export function legacyUrl(build) {
  const version = '1.20.1-' + build;
  return base + '/forge/' + version + '/forge-' + version + '-installer.jar';
}

export function groups(modern, legacy) {
  const grouped = new Map();
  for (const [xml, old] of [
    [modern, false],
    [legacy, true],
  ]) {
    for (const [, value] of xml.matchAll(/<version>([^<]+)<\/version>/g)) {
      if (old && !/^1\.20\.1-47\.\d+\.\d+$/.test(value)) continue;
      const mc = old ? '1.20.1' : minecraftFor(value);
      if (!mc || (!old && mc === '1.20.1')) continue;
      if (!grouped.has(mc)) grouped.set(mc, []);
      grouped.get(mc).push(old ? value.slice(7) : value);
    }
  }
  for (const builds of grouped.values())
    builds.sort(
      (a, b) =>
        Number(a.endsWith('-beta')) - Number(b.endsWith('-beta')) || b.localeCompare(a, 'en', { numeric: true }),
    );
  return grouped;
}

async function remote(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + url);
  return response.text();
}

async function collect() {
  const [manifest, modern, legacy] = await Promise.all([
    remote(manifestUrl),
    remote(base + '/neoforge/maven-metadata.xml'),
    remote(base + '/forge/maven-metadata.xml'),
  ]);
  const all = groups(modern, legacy);
  const versions = JSON.parse(manifest).versions.filter((v) => v.type === 'release' && all.has(v.id));
  if (!versions.some((v) => v.id === '1.20.1') || !versions.some((v) => v.id === '1.21.1'))
    throw new Error('Incomplete NeoForge metadata');
  const rows = [];
  for (let offset = 0; offset < versions.length; offset += 5) {
    rows.push(
      ...(await Promise.all(
        versions.slice(offset, offset + 5).map(async (v) => {
          const builds = all.get(v.id);
          const recommended = builds[0];
          const previous = cache?.versions.find((row) => row.version === v.id);
          const java =
            previous?.manifest === v.sha1 ? previous.java : JSON.parse(await remote(v.url)).javaVersion.majorVersion;
          if (!Number.isInteger(java)) throw new Error('Unknown Java for ' + v.id);
          if (v.id !== '1.20.1' && previous?.recommended !== recommended) {
            const pom = await remote(base + '/neoforge/' + recommended + '/neoforge-' + recommended + '.pom');
            const target = pom.match(/<artifactId>neoform<\/artifactId>\s*<version>([\d.]+)-/);
            if (target && target[1] !== v.id) throw new Error('NeoForm mismatch for ' + recommended);
          }
          return { version: v.id, java, manifest: v.sha1, recommended, builds };
        }),
      )),
    );
  }
  if (cache?.versions.some((old) => !rows.some((row) => row.version === old.version)))
    throw new Error('Incomplete release list');
  const fresh = { updatedAt: new Date().toISOString(), versions: rows };
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file + '.tmp', JSON.stringify(fresh));
  await fs.rename(file + '.tmp', file);
  cache = fresh;
  return fresh;
}
export async function catalog(refresh = false) {
  if (!cache) {
    try {
      const saved = JSON.parse(await fs.readFile(file, 'utf8'));
      if (
        saved.versions?.length &&
        saved.versions.every(
          (row) => Array.isArray(row.builds) && row.builds.includes(row.recommended) && Number.isInteger(row.java),
        )
      )
        cache = saved;
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('[NeoForge] ignoring unreadable cache');
    }
  }
  if (cache && !refresh) return cache;
  if (!pending)
    pending = collect()
      .catch((err) => {
        console.error('[NeoForge]', err.message);
        throw new HttpError(503, 'Cannot refresh the NeoForge catalog. Check the network and retry.');
      })
      .finally(() => {
        pending = null;
      });
  return pending;
}
export function startCatalog() {
  const refresh = () => catalog(true).catch(() => {});
  refresh();
  setInterval(refresh, interval).unref();
}
export async function summary(force = false) {
  const { versions, updatedAt } = await catalog(force);
  return { updatedAt, versions: versions.map(({ version, java, recommended }) => ({ version, java, recommended })) };
}
export async function details(version) {
  const row = (await catalog()).versions.find((r) => r.version === version);
  if (!row) throw new HttpError(400, 'No published NeoForge build for Minecraft ' + version);
  return row;
}
export function checkBuild(row, build) {
  if (build && !row.builds.includes(build))
    throw new HttpError(
      400,
      'NeoForge ' + build + ' is incompatible with Minecraft ' + row.version + '. Suggested build: ' + row.recommended,
    );
  return build || row.recommended;
}
export async function resolveNeo(server) {
  const row = await details(server.version);
  return { ...server, loaderVersion: checkBuild(row, server.loaderVersion), neoJava: row.java };
}
