import { lookup } from 'node:dns/promises';
import { validPassword } from './auth.js';
import { mapFiles, startMaps } from './maps.js';
import { startCatalog } from './neoforge.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { buildRouter } from './routes.js';
import { attachConsoleWs } from './console.js';
import { docker, ensureNetwork, resolveHostServersDir } from './docker.js';
import { listServers } from './servers.js';
import { startBackupScheduler } from './world.js';

const app = express();
if (!validPassword(config.password)) {
  throw new Error('PANEL_PASSWORD doit contenir au moins 15 caractères, dont 6 distincts. Utilisez un secret aléatoire.');
}
// Only the configured reverse proxy may supply the client IP and HTTPS scheme.
if (process.env.PANEL_PROXY) {
  const refreshProxy = async () => {
    try {
      const addresses = await lookup(process.env.PANEL_PROXY, { all: true });
      app.set('trust proxy', addresses.map(({ address }) => address));
    } catch (error) {
      app.set('trust proxy', false);
      console.warn('[proxy] Résolution impossible', error.code);
    }
  };
  await refreshProxy();
  setInterval(refreshProxy, 60000).unref();
}
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.use('/api', buildRouter());
mapFiles(app);

if (fs.existsSync(config.webDist)) {
  for (const page of ['privacy', 'terms']) {
    app.get('/' + page, (_req, res) => res.sendFile(path.join(config.webDist, page + '.html')));
  }
  app.use(express.static(config.webDist, { index: false, maxAge: '1d' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(config.webDist, 'index.html'));
  });
} else {
  console.warn(`[web] Build frontend introuvable (${config.webDist}) — lancez "npm run build".`);
}

const server = http.createServer(app);
attachConsoleWs(server, (address) => app.get('trust proxy fn')(address, 0));

async function bootstrap() {
  try {
    const info = await docker.version();
    console.log(`[docker] Connecté au daemon Docker ${info.Version} (API ${info.ApiVersion})`);
  } catch (err) {
    console.error('[docker] Impossible de joindre /var/run/docker.sock :', err.message);
  }
  await resolveHostServersDir();
  await ensureNetwork(config.mcNetwork).catch((e) => console.warn('[docker] Réseau :', e.message));
  const servers = await listServers().catch(() => []);
  console.log(`[servers] ${servers.length} serveur(s) enregistré(s) : ${servers.map((s) => s.id).join(', ') || '—'}`);
  if (!config.curseforgeApiKey)
    console.warn(
      '[modpacks] CURSEFORGE_API_KEY non défini : recherche/import CurseForge désactivés (Modrinth reste disponible)',
    );
  startMaps();
  startCatalog();
  startBackupScheduler();
}

server.listen(config.port, async () => {
  console.log(`[panel] muchosblock écoute sur :${config.port}`);
  await bootstrap();
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log(`[panel] ${sig} reçu, arrêt…`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
