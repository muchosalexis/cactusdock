import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { HttpError, getServer, updateServer, serverStatus } from './servers.js';
import { downloadTo, exists, unzipTo } from './archive.js';
import { createJob, hasRunningJob } from './jobs.js';
import { safeFilename } from './mods.js';

const CF_API = 'https://api.curseforge.com/v1';
const CF_GAME_MINECRAFT = 432;
const CF_CLASS_MODPACKS = 4471;
const CF_LOADER_TYPE = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const MODRINTH_API = 'https://api.modrinth.com/v2';
const UA = 'muchosblock-panel/1.0 (https://github.com/muchosalexis/muchosblock)';

const LOADER_TO_TYPE = {
  neoforge: 'NEOFORGE',
  forge: 'FORGE',
  fabric: 'FABRIC',
  'fabric-loader': 'FABRIC',
  quilt: 'FABRIC',
  'quilt-loader': 'FABRIC',
};

export function curseforgeEnabled() {
  return Boolean(config.curseforgeApiKey);
}

/* ------------------------------ CurseForge API ------------------------------ */

async function cf(pathname, { params, method = 'GET', body } = {}) {
  if (!curseforgeEnabled()) throw new HttpError(503, 'CurseForge API key not configured (CURSEFORGE_API_KEY)');
  const url = new URL(`${CF_API}${pathname}`);
  for (const [k, v] of Object.entries(params || {}))
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method,
    headers: {
      'x-api-key': config.curseforgeApiKey,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      'User-Agent': UA,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 403)
    throw new HttpError(
      502,
      'CurseForge rejected the API key (403). A Core API key from console.curseforge.com is required.',
    );
  if (res.status === 404) return null;
  if (!res.ok) throw new HttpError(502, `CurseForge responded with ${res.status}`);
  return res.json();
}

function normalizeCfPack(m) {
  return {
    provider: 'curseforge',
    id: String(m.id),
    slug: m.slug,
    title: m.name,
    description: m.summary,
    author: m.authors?.[0]?.name || '',
    downloads: m.downloadCount || 0,
    icon: m.logo?.thumbnailUrl || m.logo?.url || null,
    url: m.links?.websiteUrl || `https://www.curseforge.com/minecraft/modpacks/${m.slug}`,
    versions: [...new Set((m.latestFilesIndexes || []).map((f) => f.gameVersion))].slice(0, 6),
  };
}

export async function searchCurseForgeModpacks({ query, version, loader, limit = 20 }) {
  const data = await cf('/mods/search', {
    params: {
      gameId: CF_GAME_MINECRAFT,
      classId: CF_CLASS_MODPACKS,
      searchFilter: query || '',
      modLoaderType: CF_LOADER_TYPE[loader],
      gameVersion: version || '',
      pageSize: Math.min(Number(limit) || 20, 50),
      sortField: query ? 1 : 2,
      sortOrder: 'desc',
    },
  });
  return { total: data?.pagination?.totalCount || 0, hits: (data?.data || []).map(normalizeCfPack) };
}

/** Accepts a numeric id, a slug, or a curseforge.com URL. */
export async function resolveCurseForgeModpack(ref) {
  const s = String(ref || '').trim();
  if (!s) throw new HttpError(400, 'Empty reference');
  if (/^\d+$/.test(s)) {
    const data = await cf(`/mods/${s}`);
    if (!data?.data) throw new HttpError(404, 'CurseForge project not found');
    return normalizeCfPack(data.data);
  }
  let slug = s;
  const m = s.match(/curseforge\.com\/minecraft\/modpacks\/([\w-]+)/i);
  if (m) slug = m[1];
  if (!/^[\w-]+$/.test(slug)) throw new HttpError(400, 'Invalid CurseForge reference');
  const data = await cf('/mods/search', { params: { gameId: CF_GAME_MINECRAFT, classId: CF_CLASS_MODPACKS, slug } });
  const hit = data?.data?.[0];
  if (!hit) throw new HttpError(404, `No CurseForge modpack found for "${slug}"`);
  return normalizeCfPack(hit);
}

export async function curseForgeModpackFiles(modId, version, loader) {
  const data = await cf(`/mods/${Number(modId)}/files`, {
    params: { gameVersion: version || '', modLoaderType: CF_LOADER_TYPE[loader], pageSize: 50 },
  });
  return (data?.data || [])
    .filter((f) => f.gameVersions?.some((v) => /^\d+\.\d+/.test(v)))
    .map((f) => ({
      id: String(f.id),
      name: f.displayName,
      fileName: f.fileName,
      gameVersions: f.gameVersions.filter((v) => /^\d+\.\d+/.test(v)),
      loaders: f.gameVersions.filter((v) => /forge|fabric|quilt/i.test(v)).map((v) => v.toLowerCase()),
      releaseType: f.releaseType === 1 ? 'release' : f.releaseType === 2 ? 'beta' : 'alpha',
      date: f.fileDate,
      size: f.fileLength,
      downloadable: Boolean(f.downloadUrl),
    }));
}

function cfCdnUrl(fileId, fileName) {
  const id = Number(fileId);
  return `https://edge.forgecdn.net/files/${Math.floor(id / 1000)}/${id % 1000}/${encodeURIComponent(fileName)}`;
}

async function cfFileDownloadUrl(modId, fileId, fileName) {
  try {
    const d = await cf(`/mods/${modId}/files/${fileId}/download-url`);
    if (d?.data) return d.data;
  } catch {
    /* fall through */
  }
  return fileName ? cfCdnUrl(fileId, fileName) : null;
}

/* ------------------------------ Modrinth ------------------------------ */

async function modrinth(pathname, params) {
  const url = new URL(`${MODRINTH_API}${pathname}`);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (res.status === 404) return null;
  if (!res.ok) throw new HttpError(502, `Modrinth responded with ${res.status}`);
  return res.json();
}

export async function searchModrinthModpacks({ query, version, loader, limit = 20 }) {
  const facets = [['project_type:modpack']];
  if (version) facets.push([`versions:${version}`]);
  if (loader) facets.push([`categories:${loader}`]);
  const data = await modrinth('/search', {
    query: query || '',
    facets: JSON.stringify(facets),
    limit: String(Math.min(Number(limit) || 20, 50)),
    index: query ? 'relevance' : 'downloads',
  });
  return {
    total: data?.total_hits || 0,
    hits: (data?.hits || []).map((h) => ({
      provider: 'modrinth',
      id: h.project_id,
      slug: h.slug,
      title: h.title,
      description: h.description,
      author: h.author,
      downloads: h.downloads,
      icon: h.icon_url,
      url: `https://modrinth.com/modpack/${h.slug}`,
      versions: (h.versions || [])
        .filter((v) => /^\d+\.\d+/.test(v))
        .slice(-6)
        .reverse(),
    })),
  };
}

export async function modrinthModpackVersions(projectId, version, loader) {
  const params = version ? { game_versions: JSON.stringify([version]) } : {};
  if (loader) params.loaders = JSON.stringify([loader]);
  const list = await modrinth(`/project/${encodeURIComponent(projectId)}/version`, params);
  if (!list) throw new HttpError(404, 'Modrinth project not found');
  return list.map((v) => ({
    id: v.id,
    name: v.name,
    fileName: v.files.find((f) => f.primary)?.filename || v.files[0]?.filename,
    gameVersions: v.game_versions,
    loaders: v.loaders,
    releaseType: v.version_type,
    date: v.date_published,
    size: (v.files.find((f) => f.primary) || v.files[0])?.size || 0,
    downloadable: true,
  }));
}

async function modrinthFallback(ctx, { slug, name, loader, version }) {
  const candidates = [];
  if (slug) {
    const p = await modrinth(`/project/${encodeURIComponent(slug)}`).catch(() => null);
    if (p?.id) candidates.push(p.id);
  }
  if (candidates.length === 0 && name) {
    const s = await modrinth('/search', {
      query: name,
      facets: JSON.stringify([['project_type:mod'], [`categories:${loader}`], [`versions:${version}`]]),
      limit: '5',
    }).catch(() => null);
    const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
    const hit = (s?.hits || []).find((h) => norm(h.title) === norm(name) || norm(h.slug) === norm(slug || name));
    if (hit) candidates.push(hit.project_id);
  }
  for (const projectId of candidates) {
    const versions = await modrinth(`/project/${projectId}/version`, {
      loaders: JSON.stringify([loader]),
      game_versions: JSON.stringify([version]),
    }).catch(() => null);
    if (!versions?.length) continue;
    const best = versions.find((v) => v.version_type === 'release') || versions[0];
    const file = best.files.find((f) => f.primary) || best.files[0];
    if (file?.url) return { url: file.url, fileName: file.filename };
  }
  return null;
}

/* ------------------------------ Import ------------------------------ */

function parseLoaderId(id) {
  // "neoforge-21.1.248" | "forge-47.3.0" | "fabric-0.16.9" | "quilt-0.26.0"
  const m = String(id || '').match(/^([a-z-]+?)-(.+)$/i);
  if (!m) return { loader: '', loaderVersion: '' };
  return { loader: m[1].toLowerCase(), loaderVersion: m[2] };
}

async function clearMods(modsDir) {
  await fs.mkdir(modsDir, { recursive: true });
  for (const f of await fs.readdir(modsDir)) {
    if (/\.jar(\.disabled)?$/i.test(f)) await fs.rm(path.join(modsDir, f), { force: true });
  }
}

/** Copies `src` dir into data/, redirecting a top-level `mods/` folder to the panel-managed mods dir. */
async function applyOverrides(src, dataDir, modsDir, ctx) {
  if (!(await exists(src))) return 0;
  let count = 0;
  for (const entry of await fs.readdir(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    if (entry.name === 'mods' && entry.isDirectory()) {
      for (const jar of await fs.readdir(from)) {
        if (!/\.jar$/i.test(jar)) continue;
        await fs.copyFile(path.join(from, jar), path.join(modsDir, safeFilename(jar)));
        count++;
      }
      continue;
    }
    await fs.cp(from, path.join(dataDir, entry.name), { recursive: true, force: true });
    count++;
  }
  ctx.log(`Applied overrides (${count} entr${count === 1 ? 'y' : 'ies'})`);
  return count;
}

async function importCurseForgeManifest(ctx, { zipPath, extractDir, manifest, server, dataDir, modsDir }) {
  const mcVersion = manifest.minecraft?.version;
  const primary = (manifest.minecraft?.modLoaders || []).find((l) => l.primary) || manifest.minecraft?.modLoaders?.[0];
  const { loader, loaderVersion } = parseLoaderId(primary?.id);
  const type = LOADER_TO_TYPE[loader];
  if (!mcVersion || !type) throw new HttpError(400, `Unsupported modpack loader "${primary?.id || '?'}"`);
  ctx.log(
    `Modpack "${manifest.name || 'unknown'}" ${manifest.version || ''} — Minecraft ${mcVersion}, ${loader} ${loaderVersion}`,
  );

  const files = (manifest.files || []).filter((f) => f.required !== false);
  ctx.log(`${files.length} mod files to resolve`);
  const unresolved = [];
  let installed = 0;

  // Resolve file metadata in batches
  const fileMeta = new Map();
  const modMeta = new Map();
  if (files.length) {
    if (!curseforgeEnabled()) {
      throw new HttpError(503, 'This is a CurseForge modpack: resolving its mod list requires CURSEFORGE_API_KEY');
    }
    const fileIds = files.map((f) => Number(f.fileID));
    for (let i = 0; i < fileIds.length; i += 50) {
      const chunk = fileIds.slice(i, i + 50);
      const d = await cf('/mods/files', { method: 'POST', body: { fileIds: chunk } });
      for (const f of d?.data || []) fileMeta.set(f.id, f);
    }
    const modIds = [...new Set(files.map((f) => Number(f.projectID)))];
    for (let i = 0; i < modIds.length; i += 50) {
      const chunk = modIds.slice(i, i + 50);
      const d = await cf('/mods', { method: 'POST', body: { modIds: chunk } });
      for (const m of d?.data || []) modMeta.set(m.id, m);
    }
  }

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const meta = fileMeta.get(Number(f.fileID));
    const mod = modMeta.get(Number(f.projectID));
    const label = mod?.name || `project ${f.projectID}`;
    ctx.progress(10 + (i / Math.max(1, files.length)) * 80);
    try {
      let url = meta?.downloadUrl || null;
      let fileName = meta?.fileName || null;
      if (!url) url = await cfFileDownloadUrl(f.projectID, f.fileID, fileName);
      if (url && fileName) {
        try {
          await downloadTo(url, path.join(modsDir, safeFilename(fileName)));
          installed++;
          ctx.log(`✓ ${label} — ${fileName}`);
          continue;
        } catch (err) {
          ctx.log(`CurseForge download failed for ${label} (${err.message}), trying Modrinth…`, 'warn');
        }
      }
      const alt = await modrinthFallback(ctx, { slug: mod?.slug, name: mod?.name, loader, version: mcVersion });
      if (alt) {
        await downloadTo(alt.url, path.join(modsDir, safeFilename(alt.fileName)));
        installed++;
        ctx.log(`✓ ${label} — ${alt.fileName} (from Modrinth)`);
      } else {
        unresolved.push({
          name: label,
          fileName,
          url: mod?.links?.websiteUrl || `https://www.curseforge.com/projects/${f.projectID}`,
          fileId: f.fileID,
        });
        ctx.log(`✗ ${label} — not available via API, download manually`, 'warn');
      }
    } catch (err) {
      unresolved.push({
        name: label,
        fileName: meta?.fileName || null,
        url: mod?.links?.websiteUrl || `https://www.curseforge.com/projects/${f.projectID}`,
        fileId: f.fileID,
      });
      ctx.log(`✗ ${label} — ${err.message}`, 'warn');
    }
  }

  const overrides = path.resolve(extractDir, manifest.overrides || 'overrides');
  if (!overrides.startsWith(extractDir + path.sep)) throw new HttpError(400, 'Invalid overrides directory');
  await applyOverrides(overrides, dataDir, modsDir, ctx);

  return { name: manifest.name, version: mcVersion, loader, loaderVersion, installed, unresolved, skipped: 0 };
}

async function importModrinthIndex(ctx, { extractDir, index, server, dataDir, modsDir }) {
  const deps = index.dependencies || {};
  const mcVersion = deps.minecraft;
  const loaderKey = ['neoforge', 'forge', 'fabric-loader', 'quilt-loader'].find((k) => deps[k]);
  const type = LOADER_TO_TYPE[loaderKey];
  if (!mcVersion || !type) throw new HttpError(400, 'Unsupported .mrpack: missing minecraft or loader dependency');
  const loaderVersion = deps[loaderKey];
  const loader = loaderKey.replace('-loader', '');
  ctx.log(
    `Modpack "${index.name || 'unknown'}" ${index.versionId || ''} — Minecraft ${mcVersion}, ${loader} ${loaderVersion}`,
  );

  const files = index.files || [];
  let installed = 0;
  let skipped = 0;
  const unresolved = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    ctx.progress(10 + (i / Math.max(1, files.length)) * 80);
    if (f.env?.server === 'unsupported') {
      skipped++;
      continue;
    }
    const rel = String(f.path || '').replace(/\\/g, '/');
    if (rel.includes('..') || rel.startsWith('/')) continue;
    const url = f.downloads?.[0];
    if (!url) continue;
    const dest = rel.startsWith('mods/')
      ? path.join(modsDir, safeFilename(path.posix.basename(rel)))
      : path.join(dataDir, rel);
    try {
      await downloadTo(url, dest);
      installed++;
      ctx.log(`✓ ${path.posix.basename(rel)}`);
    } catch (err) {
      unresolved.push({ name: path.posix.basename(rel), fileName: path.posix.basename(rel), url, fileId: null });
      ctx.log(`✗ ${rel} — ${err.message}`, 'warn');
    }
  }
  if (skipped) ctx.log(`Skipped ${skipped} client-only file${skipped === 1 ? '' : 's'}`);

  await applyOverrides(path.join(extractDir, 'overrides'), dataDir, modsDir, ctx);
  await applyOverrides(path.join(extractDir, 'server-overrides'), dataDir, modsDir, ctx);

  return { name: index.name, version: mcVersion, loader, loaderVersion, installed, unresolved, skipped };
}

async function importModpackZip(ctx, server, zipPath, { replace }) {
  const base = path.join(config.serversDir, server.id);
  const dataDir = path.join(base, 'data');
  const modsDir = path.join(base, 'mods');
  const extractDir = path.join(base, '.tmp', `modpack-${Date.now()}`);
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(modsDir, { recursive: true });
  try {
    ctx.log('Extracting modpack archive…');
    await unzipTo(zipPath, extractDir);
    ctx.progress(8);
    const hasManifest = await exists(path.join(extractDir, 'manifest.json'));
    const hasIndex = await exists(path.join(extractDir, 'modrinth.index.json'));
    if (!hasManifest && !hasIndex)
      throw new HttpError(
        400,
        'Unrecognised modpack: no manifest.json (CurseForge) or modrinth.index.json (Modrinth) found',
      );
    const metadata = JSON.parse(
      await fs.readFile(path.join(extractDir, hasManifest ? 'manifest.json' : 'modrinth.index.json'), 'utf8'),
    );
    let version, loader, loaderVersion;
    if (hasManifest) {
      version = metadata.minecraft?.version;
      const loaders = metadata.minecraft?.modLoaders || [];
      ({ loader, loaderVersion } = parseLoaderId((loaders.find((l) => l.primary) || loaders[0])?.id));
      if (metadata.files?.some((f) => f.required !== false) && !curseforgeEnabled())
        throw new HttpError(503, 'CurseForge API key required');
    } else {
      const deps = metadata.dependencies || {};
      version = deps.minecraft;
      loader = ['neoforge', 'forge', 'fabric-loader', 'quilt-loader'].find((k) => deps[k]);
      loaderVersion = deps[loader];
    }
    const type = LOADER_TO_TYPE[loader];
    if (!version || !type || !loaderVersion)
      throw new HttpError(400, 'Missing or unsupported modpack version or loader');
    let result;
    await updateServer(server.id, { type, version, loaderVersion }, async (next) => {
      if (replace) {
        ctx.log('Removing existing mods…');
        await clearMods(modsDir);
      }
      result = hasManifest
        ? await importCurseForgeManifest(ctx, { zipPath, extractDir, manifest: metadata, server, dataDir, modsDir })
        : await importModrinthIndex(ctx, { extractDir, index: metadata, server, dataDir, modsDir });
      result.loaderVersion = next.loaderVersion;
    });
    return result;
  } finally {
    await fs.rm(extractDir, { recursive: true, force: true });
  }
}

/**
 * Starts a modpack import job.
 * source: { kind: 'curseforge', modId, fileId? } | { kind: 'modrinth', projectId, versionId? } | { kind: 'upload', path }
 */
export async function startModpackImport(id, source, { replace = true } = {}) {
  const server = await getServer(id);
  const status = await serverStatus(server);
  if (status.state !== 'offline') throw new HttpError(409, 'Stop the server before importing a modpack');
  if (hasRunningJob(id)) throw new HttpError(409, 'Another job is already running for this server');

  const tmpDir = path.join(config.serversDir, id, '.tmp');
  await fs.mkdir(tmpDir, { recursive: true });

  return createJob(id, 'modpack-import', async (ctx) => {
    let zipPath = null;
    let cleanup = false;
    try {
      if (source.kind === 'upload') {
        zipPath = source.path;
        cleanup = true;
        ctx.log(`Importing uploaded archive ${path.basename(source.originalName || zipPath)}`);
      } else if (source.kind === 'curseforge') {
        const modId = Number(source.modId);
        let fileId = source.fileId ? Number(source.fileId) : null;
        const mod = await cf(`/mods/${modId}`);
        if (!mod?.data) throw new HttpError(404, 'CurseForge modpack not found');
        ctx.log(`CurseForge modpack: ${mod.data.name}`);
        let file;
        if (fileId) {
          const d = await cf(`/mods/${modId}/files/${fileId}`);
          file = d?.data;
        } else {
          const d = await cf(`/mods/${modId}/files`, { params: { pageSize: 20 } });
          file = (d?.data || []).sort((a, b) => b.fileDate.localeCompare(a.fileDate))[0];
        }
        if (!file) throw new HttpError(404, 'No downloadable file for this modpack');
        fileId = file.id;
        const url = file.downloadUrl || (await cfFileDownloadUrl(modId, fileId, file.fileName));
        if (!url)
          throw new HttpError(
            409,
            'This modpack disallows API downloads — export it from the CurseForge app and upload the zip instead',
          );
        zipPath = path.join(tmpDir, `cf-${modId}-${fileId}.zip`);
        cleanup = true;
        ctx.log(`Downloading ${file.fileName} (${Math.round((file.fileLength || 0) / 1024 / 1024)} MB)…`);
        await downloadTo(url, zipPath);
      } else if (source.kind === 'modrinth') {
        const versions = await modrinth(`/project/${encodeURIComponent(source.projectId)}/version`);
        if (!versions?.length) throw new HttpError(404, 'Modrinth modpack not found');
        const v = source.versionId ? versions.find((x) => x.id === source.versionId) : versions[0];
        if (!v) throw new HttpError(404, 'Modpack version not found');
        const file = v.files.find((f) => f.primary) || v.files[0];
        ctx.log(`Modrinth modpack ${v.name}: downloading ${file.filename}…`);
        zipPath = path.join(tmpDir, `mr-${v.id}.mrpack`);
        cleanup = true;
        await downloadTo(file.url, zipPath);
      } else {
        throw new HttpError(400, 'Unknown modpack source');
      }
      ctx.progress(5);
      const result = await importModpackZip(ctx, server, zipPath, { replace });
      ctx.log(
        `Done: ${result.installed} mod${result.installed === 1 ? '' : 's'} installed${result.unresolved.length ? `, ${result.unresolved.length} to add manually` : ''}. Server set to ${result.loader} ${result.loaderVersion} / Minecraft ${result.version}.`,
      );
      return result;
    } finally {
      if (cleanup && zipPath) await fs.rm(zipPath, { force: true });
    }
  });
}
