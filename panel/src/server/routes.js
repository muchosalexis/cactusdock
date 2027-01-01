import { attachMaps } from './maps.js';
import { summary, details } from './neoforge.js';
import { configurationBusy, versionInfo } from './servers.js';
import * as drive from './drive.js';
import { driveJob } from './world.js';
import { savingAlert } from './saving.js';
import { hasRunningJob } from './jobs.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { config } from './config.js';
import { getPublicHost } from './publicHost.js';
import {
  checkPassword,
  loginLimiter,
  protectApi,
  clearSessionCookie,
  createSession,
  isAuthenticatedRequest,
  requireAuth,
  setSessionCookie,
} from './auth.js';
import {
  HttpError,
  SERVER_TYPES,
  allocatePort,
  createServer,
  deleteServer,
  getServer,
  killServer,
  listServers,
  playerList,
  restartServer,
  sendCommand,
  serverStats,
  serverStatus,
  startServer,
  stopServer,
  updateServer,
} from './servers.js';
import {
  deleteMod,
  installFromModrinth,
  listMods,
  modrinthProject,
  modsDownloadStream,
  saveUploadedMods,
  searchModrinth,
  toggleMod,
} from './mods.js';
import {
  curseForgeModpackFiles,
  curseforgeEnabled,
  modrinthModpackVersions,
  resolveCurseForgeModpack,
  searchCurseForgeModpacks,
  searchModrinthModpacks,
  startModpackImport,
} from './modpacks.js';
import {
  LEVEL_TYPES,
  backupPath,
  deleteBackup,
  listBackups,
  regenerateWorld,
  renameBackup,
  restoreBackup,
  startManualBackup,
  startWorldUpload,
  worldDownloadStream,
  worldInfo,
} from './world.js';
import { getJob, listJobs } from './jobs.js';

const uploadMem = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024, files: 20 },
});

const uploadDisk = multer({
  storage: multer.diskStorage({
    destination: async (req, _file, cb) => {
      try {
        const dir = path.join(config.serversDir, req.params.id, '.tmp');
        await fs.mkdir(dir, { recursive: true });
        cb(null, dir);
      } catch (err) {
        cb(err);
      }
    },
    filename: (_req, file, cb) =>
      cb(null, `upload-${Date.now()}-${path.basename(file.originalname).replace(/[^\w.\-]/g, '_')}`),
  }),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function jobView(job) {
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    progress: job.progress,
    log: job.log,
    result: job.result,
    error: job.error,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
  };
}

export function buildRouter() {
  const api = Router();

  api.get('/health', (_req, res) => res.json({ ok: true }));

  api.use(protectApi);
  api.get('/public/site', (_req, res) => {
    const email = process.env.CONTACT_EMAIL?.trim() || '';
    res.json({ contact: /^[\w.+-]+@[\w.-]+\.[a-z]+$/i.test(email) ? email : '' });
  });
  api.post('/auth/login', loginLimiter(), (req, res) => {
    if (!checkPassword(req.body?.password)) {
      return res.status(401).json({ error: 'Incorrect password' });
    }
    setSessionCookie(req, res, createSession());
    res.json({ ok: true });
  });
  api.post('/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });
  api.get('/auth/me', (req, res) => {
    res.json({ authenticated: isAuthenticatedRequest(req) });
  });

  attachMaps(api, wrap);
  api.use(requireAuth);
  api.get(
    '/versions/neoforge',
    wrap(async (_req, res) => res.json(await summary())),
  );
  api.post(
    '/versions/neoforge/refresh',
    wrap(async (_req, res) => res.json(await summary(true))),
  );
  api.get(
    '/versions/neoforge/:minecraft',
    wrap(async (req, res) => res.json(await details(req.params.minecraft))),
  );
  api.use('/servers/:id', (req, res, next) => {
    if (
      req.method !== 'GET' &&
      (hasRunningJob(req.params.id) || configurationBusy(req.params.id)) &&
      /^\/(?:start|restart|backups|world|drive|modpack|$)/.test(req.path)
    ) {
      return res.status(409).json({ error: 'Server job in progress' });
    }
    next();
  });
  api.get(
    '/google/callback',
    wrap(async (req, res) => {
      const id = await drive.callback(req.query, req.cookies.muchosblock_session);
      res.redirect('/#/server/' + id + '/world');
    }),
  );
  api.get(
    '/servers/:id/drive',
    wrap(async (req, res) => res.json(await drive.driveStatus(req.params.id))),
  );
  api.post(
    '/servers/:id/drive/connect',
    wrap(async (req, res) => res.json(await drive.connect(req.params.id, req.cookies.muchosblock_session))),
  );
  api.delete(
    '/servers/:id/drive',
    wrap(async (req, res) => {
      await drive.disconnect(req.params.id);
      res.json({ ok: true });
    }),
  );
  api.get(
    '/servers/:id/drive/backups',
    wrap(async (req, res) => res.json(await drive.remoteBackups(req.params.id))),
  );
  api.post(
    '/servers/:id/drive/backups/:fileId/restore',
    wrap(async (req, res) => {
      res.status(202).json(jobView(await driveJob(req.params.id, req.params.fileId, true)));
    }),
  );
  api.post(
    '/servers/:id/drive/backups/:name/retry',
    wrap(async (req, res) => {
      res.status(202).json(jobView(await driveJob(req.params.id, req.params.name, false)));
    }),
  );

  api.get(
    '/meta',
    wrap(async (_req, res) => {
      res.json({
        types: SERVER_TYPES,
        levelTypes: LEVEL_TYPES,
        publicHost: await getPublicHost(),
        suggestedPort: await allocatePort().catch(() => null),
        curseforge: curseforgeEnabled(),
        maxUploadBytes: config.maxUploadBytes,
      });
    }),
  );

  /* ---- Servers ---- */
  api.get(
    '/servers',
    wrap(async (_req, res) => {
      const servers = await listServers();
      const enriched = await Promise.all(
        servers.map(async (s) => {
          const status = await serverStatus(s);
          const [stats, players] =
            status.state === 'online'
              ? await Promise.all([serverStats(s), playerList(s.id)])
              : [status.state === 'starting' ? await serverStats(s) : null, null];
          return { ...s, savingAlert: await savingAlert(s.id), status, stats, players };
        }),
      );
      res.json(enriched);
    }),
  );

  api.post(
    '/servers',
    wrap(async (req, res) => {
      const server = await createServer(req.body || {});
      res.status(201).json(server);
    }),
  );

  api.get(
    '/servers/:id',
    wrap(async (req, res) => {
      const server = await getServer(req.params.id);
      const status = await serverStatus(server);
      const stats = status.state !== 'offline' ? await serverStats(server) : null;
      const players = status.state === 'online' ? await playerList(server.id) : null;
      res.json({
        ...server,
        runtime: await versionInfo(server),
        savingAlert: await savingAlert(server.id),
        status,
        stats,
        players,
      });
    }),
  );

  api.patch(
    '/servers/:id',
    wrap(async (req, res) => {
      res.json(await updateServer(req.params.id, req.body || {}));
    }),
  );

  api.delete(
    '/servers/:id',
    wrap(async (req, res) => {
      const purge = req.query.purge === 'true';
      res.json(await deleteServer(req.params.id, { purge }));
    }),
  );

  api.post(
    '/servers/:id/start',
    wrap(async (req, res) => res.json(await startServer(req.params.id))),
  );
  api.post(
    '/servers/:id/stop',
    wrap(async (req, res) => res.json(await stopServer(req.params.id))),
  );
  api.post(
    '/servers/:id/kill',
    wrap(async (req, res) => res.json(await killServer(req.params.id))),
  );
  api.post(
    '/servers/:id/restart',
    wrap(async (req, res) => res.json(await restartServer(req.params.id))),
  );

  api.post(
    '/servers/:id/command',
    wrap(async (req, res) => {
      const command = String(req.body?.command || '').trim();
      if (!command) throw new HttpError(400, 'Empty command');
      res.json({ output: await sendCommand(req.params.id, command) });
    }),
  );

  /* ---- Jobs ---- */
  api.get(
    '/servers/:id/jobs',
    wrap(async (req, res) => {
      await getServer(req.params.id);
      res.json(listJobs(req.params.id).map(jobView));
    }),
  );
  api.get(
    '/jobs/:jobId',
    wrap(async (req, res) => {
      const job = getJob(req.params.jobId);
      if (!job) throw new HttpError(404, 'Job not found');
      res.json(jobView(job));
    }),
  );

  /* ---- Mods ---- */
  api.get(
    '/servers/:id/mods',
    wrap(async (req, res) => res.json(await listMods(req.params.id))),
  );

  api.post(
    '/servers/:id/mods',
    uploadMem.array('files'),
    wrap(async (req, res) => {
      if (!req.files?.length) throw new HttpError(400, 'No file received');
      res.status(201).json({ saved: await saveUploadedMods(req.params.id, req.files) });
    }),
  );

  api.get(
    '/servers/:id/mods/download',
    wrap(async (req, res) => {
      const includeDisabled = ['1', 'true'].includes(String(req.query.disabled || ''));
      const { child, filename } = await modsDownloadStream(req.params.id, { includeDisabled });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      child.stdout.pipe(res);
      child.on('error', () => res.destroy());
      req.on('close', () => child.kill());
    }),
  );

  api.post(
    '/servers/:id/mods/modrinth',
    wrap(async (req, res) => {
      res.status(201).json(await installFromModrinth(req.params.id, req.body?.projectId, req.body?.versionId));
    }),
  );

  api.patch(
    '/servers/:id/mods/:file',
    wrap(async (req, res) => {
      res.json(await toggleMod(req.params.id, req.params.file, Boolean(req.body?.enabled)));
    }),
  );

  api.delete(
    '/servers/:id/mods/:file',
    wrap(async (req, res) => {
      await deleteMod(req.params.id, req.params.file);
      res.json({ ok: true });
    }),
  );

  api.get(
    '/modrinth/search',
    wrap(async (req, res) => {
      res.json(
        await searchModrinth({
          query: String(req.query.q || ''),
          loader: req.query.loader ? String(req.query.loader) : '',
          version: req.query.version ? String(req.query.version) : '',
          limit: req.query.limit,
          offset: req.query.offset,
        }),
      );
    }),
  );

  api.get(
    '/modrinth/project/:projectId',
    wrap(async (req, res) => {
      res.json(
        await modrinthProject(req.params.projectId, {
          loader: req.query.loader ? String(req.query.loader) : '',
          version: req.query.version ? String(req.query.version) : '',
        }),
      );
    }),
  );

  /* ---- Modpacks ---- */
  api.get(
    '/modpacks/search',
    wrap(async (req, res) => {
      const provider = String(req.query.provider || 'modrinth');
      const args = {
        query: String(req.query.q || ''),
        version: req.query.version ? String(req.query.version) : '',
        loader: req.query.loader ? String(req.query.loader) : '',
      };
      res.json(provider === 'curseforge' ? await searchCurseForgeModpacks(args) : await searchModrinthModpacks(args));
    }),
  );

  api.get(
    '/modpacks/curseforge/resolve',
    wrap(async (req, res) => {
      res.json(await resolveCurseForgeModpack(String(req.query.ref || '')));
    }),
  );

  api.get(
    '/modpacks/:provider/:packId/files',
    wrap(async (req, res) => {
      const version = req.query.version ? String(req.query.version) : '';
      const loader = String(req.query.loader || '');
      if (req.params.provider === 'curseforge')
        return res.json(await curseForgeModpackFiles(req.params.packId, version, loader));
      if (req.params.provider === 'modrinth')
        return res.json(await modrinthModpackVersions(req.params.packId, version, loader));
      throw new HttpError(400, 'Unknown provider');
    }),
  );

  api.post(
    '/servers/:id/modpack/import',
    wrap(async (req, res) => {
      const b = req.body || {};
      const source =
        b.provider === 'curseforge'
          ? { kind: 'curseforge', modId: b.packId, fileId: b.fileId }
          : { kind: 'modrinth', projectId: b.packId, versionId: b.fileId };
      const job = await startModpackImport(req.params.id, source, { replace: b.replace !== false });
      res.status(202).json(jobView(job));
    }),
  );

  api.post(
    '/servers/:id/modpack/upload',
    uploadDisk.single('file'),
    wrap(async (req, res) => {
      if (!req.file) throw new HttpError(400, 'No file received');
      try {
        const job = await startModpackImport(
          req.params.id,
          { kind: 'upload', path: req.file.path, originalName: req.file.originalname },
          { replace: req.query.replace !== 'false' && req.body?.replace !== 'false' },
        );
        res.status(202).json(jobView(job));
      } catch (err) {
        await fs.rm(req.file.path, { force: true });
        throw err;
      }
    }),
  );

  /* ---- World ---- */
  api.get(
    '/servers/:id/world',
    wrap(async (req, res) => res.json(await worldInfo(req.params.id))),
  );

  api.get(
    '/servers/:id/world/download',
    wrap(async (req, res) => {
      const { child, filename } = await worldDownloadStream(req.params.id);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      child.stdout.pipe(res);
      child.on('error', () => res.destroy());
      req.on('close', () => child.kill());
    }),
  );

  api.post(
    '/servers/:id/world/upload',
    uploadDisk.single('file'),
    wrap(async (req, res) => {
      if (!req.file) throw new HttpError(400, 'No file received');
      try {
        res.status(202).json(jobView(await startWorldUpload(req.params.id, req.file.path)));
      } catch (err) {
        await fs.rm(req.file.path, { force: true });
        throw err;
      }
    }),
  );

  api.post(
    '/servers/:id/world/regenerate',
    wrap(async (req, res) => {
      const b = req.body || {};
      res.status(202).json(
        jobView(
          await regenerateWorld(req.params.id, {
            seed: b.seed,
            levelType: b.levelType,
            backupFirst: Boolean(b.backupFirst),
          }),
        ),
      );
    }),
  );

  /* ---- Backups ---- */
  api.get(
    '/servers/:id/backups',
    wrap(async (req, res) => res.json(await listBackups(req.params.id))),
  );

  api.post(
    '/servers/:id/backups',
    wrap(async (req, res) => {
      res.status(202).json(jobView(await startManualBackup(req.params.id, req.body?.name)));
    }),
  );

  api.get(
    '/servers/:id/backups/:name/download',
    wrap(async (req, res) => {
      const p = await backupPath(req.params.id, req.params.name);
      res.download(p, `${req.params.id}-${req.params.name}.zip`);
    }),
  );

  api.post(
    '/servers/:id/backups/:name/restore',
    wrap(async (req, res) => {
      res.status(202).json(jobView(await restoreBackup(req.params.id, req.params.name)));
    }),
  );

  api.patch(
    '/servers/:id/backups/:name',
    wrap(async (req, res) => {
      res.json(await renameBackup(req.params.id, req.params.name, req.body?.name));
    }),
  );

  api.delete(
    '/servers/:id/backups/:name',
    wrap(async (req, res) => {
      await deleteBackup(req.params.id, req.params.name);
      res.json({ ok: true });
    }),
  );

  /* ---- Errors ---- */
  api.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large' });
    if (err?.statusCode && err?.json?.message) {
      return res
        .status(err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500)
        .json({ error: err.json.message });
    }
    console.error('[api]', err);
    res.status(500).json({ error: err?.message || 'Internal error' });
  });

  return api;
}
