import { expiredBackups } from './retention.js';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { getServer, HttpError } from './servers.js';

const env = process.env;
const dir = env.DRIVE_STATE_DIR || '/var/lib/cactusdock';
const client = { client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET };
const redirect_uri = env.GOOGLE_REDIRECT_URI ||
  (env.PANEL_ORIGIN && new URL('/api/google/callback', env.PANEL_ORIGIN).href);
const key = Buffer.from(env.GOOGLE_TOKEN_ENCRYPTION_KEY || '', 'base64');
const configured = !!(client.client_id && client.client_secret && redirect_uri && key.length === 32);
const api = 'https://www.googleapis.com/drive/v3/files';
const states = new Map();
const active = new Set();
const fields = 'id,name,size,createdTime,md5Checksum,appProperties';
const digest = (value) => crypto.createHash('sha256').update(value).digest('hex');

async function statePath(id) {
  const server = await getServer(id);
  return path.join(dir, digest(id + '@' + server.createdAt) + '.json');
}
async function load(id) {
  const file = await statePath(id);
  try {
    const { iv, tag, data } = JSON.parse(await fs.readFile(file, 'utf8'));
    const cipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
    cipher.setAAD(Buffer.from(path.basename(file)));
    cipher.setAuthTag(Buffer.from(tag, 'hex'));
    return JSON.parse(Buffer.concat([cipher.update(Buffer.from(data, 'base64')), cipher.final()]).toString());
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new HttpError(503, 'Cannot read Drive connection. Check the encryption key.');
  }
}
async function save(id, account) {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = await statePath(id);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(path.basename(file)));
  const data = Buffer.concat([cipher.update(JSON.stringify(account)), cipher.final()]);
  await fs.writeFile(
    file + '.tmp',
    JSON.stringify({ iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: data.toString('base64') }),
    { mode: 0o600 },
  );
  await fs.rename(file + '.tmp', file);
}
export async function driveStatus(id) {
  const account = await load(id);
  const { email, folder, lastUpload, errors } = account || {};
  return { configured, connected: !!account, email, folder, lastUpload, errors, busy: active.has(id) };
}
export async function exclusive(id, fn) {
  if (active.has(id)) throw new HttpError(409, 'Drive is busy');
  active.add(id);
  try {
    return await fn();
  } finally {
    active.delete(id);
  }
}
export async function disconnect(id) {
  return exclusive(id, async () => {
    await fs.rm(await statePath(id), { force: true });
    for (const [k, v] of states) if (v.id === id) states.delete(k);
  });
}
export async function connect(id, session) {
  if (!configured) throw new HttpError(503, 'Configure Google OAuth first');
  const file = await statePath(id);
  const state = crypto.randomBytes(32).toString('hex');
  states.set(state, { id, file, session: digest(session) });
  setTimeout(() => states.delete(state), 600000).unref();
  return {
    url:
      'https://accounts.google.com/o/oauth2/v2/auth?' +
      new URLSearchParams({
        client_id: client.client_id,
        redirect_uri,
        response_type: 'code',
        state,
        access_type: 'offline',
        prompt: 'consent select_account',
        scope: 'openid email https://www.googleapis.com/auth/drive.file',
      }),
  };
}
async function checked(url, options = {}) {
  const res = await fetch(url, { signal: AbortSignal.timeout(60000), ...options });
  if (!res.ok && !(options.redirect === 'manual' && res.status === 308)) {
    const reason =
      res.status === 401
        ? 'Reconnect Google Drive'
        : res.status === 403
          ? 'Check permissions and storage quota'
          : 'Google request failed';
    throw new HttpError(502, reason + ' (' + res.status + ')');
  }
  return res;
}
async function token(params) {
  const response = await checked('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ ...client, ...params }),
  });
  return response.json();
}
function google(access) {
  return (url, options = {}) =>
    checked(url, { ...options, headers: { Authorization: 'Bearer ' + access, ...options.headers } });
}
const json = (body, method = 'POST') => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
async function files(call, q) {
  const result = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q: q + ' and trashed=false',
      fields: 'nextPageToken,files(' + fields + ')',
      pageSize: '100',
      ...(pageToken ? { pageToken } : {}),
    });
    const page = await (await call(api + '?' + params)).json();
    result.push(...page.files);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return result;
}
// Keep pre-rename folders and backups in the same retention set.
function markerQuery(suffix, marker) {
  const keys = ['cactusdock', 'muchosblock'];
  return '(' + keys.map(key => `appProperties has { key='${key}${suffix}' and value='${marker}' }`).join(' or ') + ')';
}
async function folder(call, name, parent, marker) {
  const mimeType = 'application/vnd.google-apps.folder';
  const [existing] = await files(
    call,
    "'" +
      parent +
      "' in parents and mimeType='" +
      mimeType +
      "' and " + markerQuery('Folder', marker),
  );
  if (existing) return existing.id;
  return (
    await (
      await call(api, json({ mimeType, name, parents: [parent], appProperties: { cactusdockFolder: marker } }))
    ).json()
  ).id;
}
export async function callback(query, session) {
  const entry = states.get(query.state);
  if (!entry || entry.session !== digest(session) || entry.file !== (await statePath(entry.id)))
    throw new HttpError(400, 'Expired or invalid OAuth session');
  states.delete(query.state);
  const { id, file } = entry;
  if (!query.code) return id;
  return exclusive(id, async () => {
    const result = await token({ grant_type: 'authorization_code', code: query.code, redirect_uri });
    if (!result.refresh_token) throw new HttpError(400, 'Offline access denied');
    const call = google(result.access_token);
    const { email } = await (await call('https://openidconnect.googleapis.com/v1/userinfo')).json();
    const root = await folder(call, 'CactusDock', 'root', 'root');
    const marker = path.basename(file, '.json');
    const target = await folder(call, id, root, marker);
    await save(id, { email, folder: target, marker, refresh: result.refresh_token, errors: {} });
    return id;
  });
}
async function authorize(account) {
  if (!account) throw new HttpError(409, 'Connect Google Drive first');
  try {
    const { access_token } = await token({ grant_type: 'refresh_token', refresh_token: account.refresh });
    return google(access_token);
  } catch {
    throw new HttpError(502, 'Cannot refresh Drive access. Check network or reconnect.');
  }
}
async function list(call, account) {
  const items = await files(
    call,
    "'" +
      account.folder +
      "' in parents and " + markerQuery('', account.marker),
  );
  return items
    .map((f) => ({
      ...f,
      daily: f.appProperties.daily,
      createdAt: f.appProperties.createdAt || f.createdTime,
      size: Number(f.size),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export async function remoteBackups(id) {
  const account = await load(id);
  return list(await authorize(account), account);
}
export async function checksum(file) {
  const hash = crypto.createHash('md5');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
export async function upload(call, metadata, file, size) {
  const init = json(metadata);
  init.headers['X-Upload-Content-Length'] = String(size);
  const response = await call(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=' + fields,
    init,
  );
  const url = response.headers.get('location');
  if (!url || new URL(url).origin !== 'https://www.googleapis.com') throw new Error('Invalid upload session');
  const handle = await fs.open(file, 'r');
  try {
    let pos = 0,
      failures = 0,
      probe = false;
    const buffer = Buffer.alloc(8 * 1024 * 1024);
    while (true) {
      const length = probe ? 0 : Math.min(buffer.length, size - pos);
      if (length && (await handle.read(buffer, 0, length, pos)).bytesRead !== length)
        throw new Error('Backup changed during upload');
      const range = length ? 'bytes ' + pos + '-' + (pos + length - 1) + '/' + size : 'bytes */' + size;
      let res;
      try {
        res = await call(url, {
          method: 'PUT',
          redirect: 'manual',
          signal: AbortSignal.timeout(120000),
          headers: { 'Content-Range': range, 'Content-Type': 'application/zip' },
          body: buffer.subarray(0, length),
        });
        if (res.ok) return await res.json();
        if (res.status === 308) {
          const offset = Number(res.headers.get('range')?.split('-')[1] ?? -1) + 1;
          if (offset > pos) failures = 0;
          else if (++failures > 4) throw new Error('Upload stalled');
          pos = offset;
          probe = false;
          continue;
        }
      } catch (error) {
        if (error instanceof HttpError && !error.message.includes('(429)') && !/\(5\d\d\)/.test(error.message))
          throw error;
        res = null;
      }
      if (++failures > 4 || (res && res.status < 500 && res.status !== 429))
        throw new Error('Drive upload failed. Check quota and connection.');
      probe = true;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** failures));
    }
  } finally {
    await handle.close();
  }
}
export async function syncBackup(id, file, backup) {
  return exclusive(id, async () => {
    const account = await load(id);
    if (!account) return;
    try {
      const call = await authorize(account);
      const md5 = await checksum(file);
      const existing = (await list(call, account)).find(
        (f) => f.daily === backup.daily && f.createdAt === backup.createdAt && f.md5Checksum === md5,
      );
      const item =
        existing ||
        (await upload(
          call,
          {
            name: backup.name + '.zip',
            parents: [account.folder],
            mimeType: 'application/zip',
            appProperties: { cactusdock: account.marker, createdAt: backup.createdAt, daily: backup.daily },
          },
          file,
          backup.size,
        ));
      if (item.md5Checksum !== md5 || Number(item.size) !== backup.size)
        throw new Error('Drive integrity check failed');
      const all = await list(call, account);
      if (!all.some((f) => f.id === item.id)) throw new Error('Drive confirmation pending');
      for (const old of expiredBackups(all)) await call(api + '/' + old.id, json({ trashed: true }, 'PATCH'));
      account.lastUpload = new Date().toISOString();
      delete account.errors[backup.name];
    } catch (err) {
      account.errors[backup.name] = err.message;
      throw err;
    } finally {
      await save(id, account);
    }
  });
}
export async function download(id, fileId, dest) {
  const account = await load(id);
  const call = await authorize(account);
  const item = (await list(call, account)).find((f) => f.id === fileId);
  if (!item) throw new HttpError(404, 'Unknown Drive backup');
  const res = await call(api + '/' + item.id + '?alt=media', { signal: AbortSignal.timeout(3600000) });
  await pipeline(res.body, createWriteStream(dest, { flags: 'wx' }));
  if ((await fs.stat(dest)).size !== item.size || (await checksum(dest)) !== item.md5Checksum)
    throw new Error('Drive integrity check failed');
}
