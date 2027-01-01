import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { config } from './config.js';
import { HttpError, MODDED_TYPES, getServer } from './servers.js';

const MODRINTH_API = 'https://api.modrinth.com/v2';
const USER_AGENT = 'muchosblock-panel/1.0 (https://github.com/muchosalexis/muchosblock)';
const FILE_RE = /^[\w.\-+ ()\[\]]+\.jar(\.disabled)?$/i;

function modsDir(id) {
  return path.join(config.serversDir, id, 'mods');
}

export function safeFilename(name) {
  const base = path.basename(String(name || ''));
  if (!FILE_RE.test(base) || base.startsWith('.')) throw new HttpError(400, `Invalid file name: ${base}`);
  return base;
}

export function loaderFor(server) {
  return server.type.toLowerCase();
}

export function assertModded(server) {
  if (!MODDED_TYPES.includes(server.type)) {
    throw new HttpError(400, `${server.type} servers do not support mods (use Fabric, Forge or NeoForge)`);
  }
}

export async function listMods(id) {
  const server = await getServer(id);
  const dir = modsDir(id);
  await fs.mkdir(dir, { recursive: true });
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const mods = [];
  for (const e of entries) {
    if (!e.isFile() || !FILE_RE.test(e.name)) continue;
    const stat = await fs.stat(path.join(dir, e.name));
    mods.push({
      file: e.name,
      size: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      enabled: !e.name.endsWith('.disabled'),
    });
  }
  return { modded: MODDED_TYPES.includes(server.type), loader: loaderFor(server), mods: mods.sort((a, b) => a.file.localeCompare(b.file)) };
}

export async function deleteMod(id, file) {
  await getServer(id);
  const name = safeFilename(file);
  await fs.rm(path.join(modsDir(id), name), { force: true });
}

export async function toggleMod(id, file, enabled) {
  await getServer(id);
  const name = safeFilename(file);
  const dir = modsDir(id);
  const target = enabled ? name.replace(/\.disabled$/i, '') : name.endsWith('.disabled') ? name : `${name}.disabled`;
  if (target === name) return { file: name, enabled };
  await fs.rename(path.join(dir, name), path.join(dir, target));
  return { file: target, enabled };
}

export async function saveUploadedMods(id, files) {
  const server = await getServer(id);
  assertModded(server);
  const dir = modsDir(id);
  await fs.mkdir(dir, { recursive: true });
  const saved = [];
  for (const f of files) {
    const name = safeFilename(f.originalname);
    await fs.writeFile(path.join(dir, name), f.buffer);
    saved.push(name);
  }
  return saved;
}

/**
 * Streams a flat zip of the installed mods, ready to drop into a client's `mods/` folder.
 * A MODLIST.txt describing the loader / versions is added so the pack is self-explanatory.
 */
export async function modsDownloadStream(id, { includeDisabled = false } = {}) {
  const server = await getServer(id);
  assertModded(server);
  const { mods } = await listMods(id);
  const selected = mods.filter((m) => includeDisabled || m.enabled);
  if (selected.length === 0) throw new HttpError(404, 'No mods to export');

  const dir = modsDir(id);
  await fs.mkdir(path.join(config.serversDir, id, '.tmp'), { recursive: true });
  const tmp = await fs.mkdtemp(path.join(config.serversDir, id, '.tmp', 'mods-export-'));
  const loaderLabel = { NEOFORGE: 'NeoForge', FORGE: 'Forge', FABRIC: 'Fabric' }[server.type] || server.type;
  const enabledCount = selected.filter((m) => m.enabled).length;
  const lines = [
    `${server.name || id} — client mods`,
    '',
    `Minecraft ${server.version}`,
    `${loaderLabel}${server.loaderVersion ? ` ${server.loaderVersion}` : ''}`,
    `${enabledCount} mod${enabledCount !== 1 ? 's' : ''}${selected.length !== enabledCount ? ` (+${selected.length - enabledCount} disabled, kept with the .disabled suffix)` : ''}`,
    `Exported ${new Date().toISOString()}`,
    '',
    'How to use',
    `  1. Create a ${loaderLabel} ${server.version} instance in your launcher (CurseForge, Prism, MultiMC, Modrinth App…).`,
    '  2. Extract every .jar of this archive into the instance\'s mods/ folder (.minecraft/mods for the vanilla launcher).',
    '  3. Remove any other mod from that folder so the client matches the server exactly.',
    '',
    'Mods',
    ...selected.map((m) => `  - ${m.file}  (${(m.size / 1024 / 1024).toFixed(2)} MB)`),
    '',
  ];
  const listFile = path.join(tmp, 'MODLIST.txt');
  await fs.writeFile(listFile, lines.join('\n'));

  const child = spawn('zip', ['-j', '-q', '-', listFile, ...selected.map((m) => path.join(dir, m.file))], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('close', () => fs.rm(tmp, { recursive: true, force: true }).catch(() => {}));

  const safeId = id.replace(/[^\w.-]+/g, '-');
  return {
    child,
    filename: `${safeId}-mods-${loaderFor(server)}-${server.version}.zip`,
    count: selected.length,
  };
}

/* ----------------------------- Modrinth ----------------------------- */

async function modrinth(pathname, params) {
  const url = new URL(`${MODRINTH_API}${pathname}`);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new HttpError(502, `Modrinth responded with ${res.status}`);
  return res.json();
}

export async function searchModrinth({ query, loader, version, limit = 20, offset = 0 }) {
  const facets = [['project_type:mod']];
  if (loader) facets.push([`categories:${loader}`]);
  if (version) facets.push([`versions:${version}`]);
  const data = await modrinth('/search', {
    query: query || '',
    facets: JSON.stringify(facets),
    limit: String(Math.min(Number(limit) || 20, 50)),
    offset: String(Number(offset) || 0),
    index: query ? 'relevance' : 'downloads',
  });
  return {
    total: data.total_hits,
    hits: (data.hits || []).map((h) => ({
      projectId: h.project_id,
      slug: h.slug,
      title: h.title,
      description: h.description,
      author: h.author,
      downloads: h.downloads,
      icon: h.icon_url,
      categories: h.categories,
      clientSide: h.client_side,
      serverSide: h.server_side,
    })),
  };
}

export async function modrinthProject(projectId, { loader, version } = {}) {
  if (!/^[\w-]+$/.test(String(projectId))) throw new HttpError(400, 'Invalid Modrinth project');
  const [project, versions] = await Promise.all([
    modrinth(`/project/${projectId}`),
    modrinth(`/project/${projectId}/version`, {
      ...(loader ? { loaders: JSON.stringify([loader]) } : {}),
      ...(version ? { game_versions: JSON.stringify([version]) } : {}),
    }),
  ]);
  return {
    projectId: project.id,
    slug: project.slug,
    title: project.title,
    description: project.description,
    body: project.body,
    icon: project.icon_url,
    downloads: project.downloads,
    followers: project.followers,
    categories: project.categories,
    clientSide: project.client_side,
    serverSide: project.server_side,
    license: project.license?.id,
    sourceUrl: project.source_url,
    issuesUrl: project.issues_url,
    wikiUrl: project.wiki_url,
    discordUrl: project.discord_url,
    updated: project.updated,
    gallery: (project.gallery || []).slice(0, 6).map((g) => ({ url: g.url, title: g.title })),
    url: `https://modrinth.com/mod/${project.slug}`,
    versions: (Array.isArray(versions) ? versions : []).slice(0, 30).map((v) => ({
      id: v.id,
      name: v.name,
      number: v.version_number,
      type: v.version_type,
      date: v.date_published,
      downloads: v.downloads,
      gameVersions: v.game_versions,
      loaders: v.loaders,
      fileName: (v.files.find((f) => f.primary) || v.files[0])?.filename,
      size: (v.files.find((f) => f.primary) || v.files[0])?.size || 0,
    })),
  };
}

export async function installFromModrinth(id, projectId, versionId) {
  const server = await getServer(id);
  assertModded(server);
  if (!/^[\w-]+$/.test(String(projectId))) throw new HttpError(400, 'Invalid Modrinth project');
  const loader = loaderFor(server);
  const versions = await modrinth(`/project/${projectId}/version`, {
    loaders: JSON.stringify([loader]),
    game_versions: JSON.stringify([server.version]),
  });
  if (!Array.isArray(versions) || versions.length === 0) {
    throw new HttpError(404, `No version of this mod is compatible with ${loader} ${server.version}`);
  }
  const best = versionId
    ? versions.find((v) => v.id === versionId)
    : versions.find((v) => v.version_type === 'release') || versions[0];
  if (!best) throw new HttpError(404, 'Requested version is not compatible with this server');
  const file = best.files.find((f) => f.primary) || best.files[0];
  if (!file?.url) throw new HttpError(502, 'No downloadable file');
  const name = safeFilename(file.filename);
  const dir = modsDir(id);
  await fs.mkdir(dir, { recursive: true });

  const res = await fetch(file.url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok || !res.body) throw new HttpError(502, `Download failed (${res.status})`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(path.join(dir, name)));

  const installed = { file: name, size: file.size, version: best.version_number, projectId };
  const deps = (best.dependencies || []).filter((d) => d.dependency_type === 'required' && d.project_id);
  return { installed, requiredDependencies: deps.map((d) => d.project_id) };
}
