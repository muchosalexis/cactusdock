import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const password = process.env.PANEL_PASSWORD || '';
const origin = process.env.PANEL_ORIGIN ? new URL(process.env.PANEL_ORIGIN).origin : '';

export const config = {
  port: Number(process.env.PORT || 8080),
  serversDir: process.env.SERVERS_DIR || '/servers',
  hostServersDir: process.env.HOST_SERVERS_DIR || '',
  password,
  origin,
  secret: process.env.PANEL_SECRET || crypto.randomBytes(32).toString('hex'),
  mcNetwork: process.env.MC_NETWORK || 'cactusdock-net',
  publicHost: process.env.PUBLIC_HOST || '',
  timezone: process.env.TZ || 'Europe/Paris',
  image: process.env.MC_IMAGE || 'itzg/minecraft-server',
  curseforgeApiKey: process.env.CURSEFORGE_API_KEY || '',
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 4096) * 1024 * 1024,
  webDist: path.resolve(here, '../../dist'),
  sessionTtlMs: 1000 * 60 * 60 * 12,
  containerPrefix: process.env.LEGACY_DOCKER_NAMES === 'true' ? 'muchosblock-mc-' : 'cactusdock-mc-',
};
