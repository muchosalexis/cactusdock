export type ServerType = 'VANILLA' | 'PAPER' | 'PURPUR' | 'FABRIC' | 'FORGE' | 'NEOFORGE';
export type ServerState = 'online' | 'starting' | 'unhealthy' | 'offline';

export interface ServerConfig {
  id: string;
  name: string;
  type: ServerType;
  version: string;
  loaderVersion: string;
  memory: string;
  port: number;
  motd: string;
  difficulty: 'peaceful' | 'easy' | 'normal' | 'hard';
  gamemode: 'survival' | 'creative' | 'adventure' | 'spectator';
  maxPlayers: number;
  viewDistance: number;
  onlineMode: boolean;
  whitelistEnabled: boolean;
  whitelist: string[];
  ops: string[];
  seed: string;
  levelType: string;
  spawnProtection: number;
  commandBlocks: boolean;
  extraEnv: Record<string, string>;
  backups: BackupSettings;
  createdAt: string;
  updatedAt: string;
}

export interface BackupSettings {
  enabled: boolean;
  intervalMinutes: number;
  maxCount: number;
}

export interface ServerStatus {
  containerName: string;
  state: ServerState;
  containerExists: boolean;
  startedAt: string | null;
  exitCode?: number | null;
  configDirty: boolean;
}

export interface ServerStats {
  cpuPercent: number;
  memUsage: number;
  memLimit: number;
}

export interface Players {
  online: number;
  max: number;
  players: string[];
}

export interface Server extends ServerConfig {
  runtime?: { java: number; installed?: string };
  savingAlert?: boolean;
  status: ServerStatus;
  stats: ServerStats | null;
  players: Players | null;
}

export interface Meta {
  types: ServerType[];
  levelTypes: { id: string; label: string }[];
  publicHost: string;
  suggestedPort: number | null;
  curseforge: boolean;
  maxUploadBytes: number;
}

export interface ModrinthVersion {
  id: string;
  name: string;
  number: string;
  type: 'release' | 'beta' | 'alpha';
  date: string;
  downloads: number;
  gameVersions: string[];
  loaders: string[];
  fileName: string;
  size: number;
}

export interface ModrinthProject {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  body: string;
  icon: string | null;
  downloads: number;
  followers: number;
  categories: string[];
  clientSide: string;
  serverSide: string;
  license: string | null;
  sourceUrl: string | null;
  issuesUrl: string | null;
  wikiUrl: string | null;
  discordUrl: string | null;
  updated: string;
  gallery: { url: string; title: string | null }[];
  url: string;
  versions: ModrinthVersion[];
}

export type Provider = 'modrinth' | 'curseforge';

export interface ModpackHit {
  provider: Provider;
  id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon: string | null;
  url: string;
  versions: string[];
}

export interface ModpackFile {
  id: string;
  name: string;
  fileName: string;
  gameVersions: string[];
  loaders: string[];
  releaseType: string;
  date: string;
  size: number;
  downloadable: boolean;
}

export interface Job {
  id: string;
  kind: string;
  status: 'running' | 'done' | 'failed';
  progress: number;
  log: { t: number; level: 'info' | 'warn' | 'error'; text: string }[];
  result: unknown;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface ModpackResult {
  name: string;
  version: string;
  loader: string;
  loaderVersion: string;
  installed: number;
  skipped: number;
  unresolved: { name: string; fileName: string | null; url: string; fileId: string | null }[];
}

export interface WorldInfo {
  levelName: string;
  exists: boolean;
  dirs: string[];
  size: number;
  modifiedAt: string | null;
  liveSeed: string | null;
  configuredSeed: string;
  levelType: string;
  levelTypes: { id: string; label: string }[];
  backups: BackupSettings;
  running: boolean;
}

export interface Backup {
  daily?: string;
  name: string;
  size: number;
  createdAt: string;
  auto: boolean;
}

export interface ModFile {
  file: string;
  size: number;
  modifiedAt: string;
  enabled: boolean;
}

export interface ModsResponse {
  modded: boolean;
  loader: string;
  mods: ModFile[];
}

export interface ModrinthHit {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon: string | null;
  categories: string[];
  clientSide: string;
  serverSide: string;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    headers: init.body instanceof FormData ? undefined : { 'Content-Type': 'application/json', ...(init.headers || {}) },
    ...init,
  });
  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new CustomEvent('cactusdock:unauthorized'));
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error || `Error ${res.status}`);
  return data as T;
}

/** Upload with progress via XHR (fetch has no upload progress). */
function upload<T>(path: string, file: File, onProgress?: (p: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${path}`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.((e.loaded / e.total) * 100);
    xhr.onload = () => {
      let data: { error?: string } | null = null;
      try { data = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch { /* ignore */ }
      if (xhr.status === 401) window.dispatchEvent(new CustomEvent('cactusdock:unauthorized'));
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, data?.error || `Error ${xhr.status}`));
    };
    xhr.onerror = () => reject(new ApiError(0, 'Network error'));
    const fd = new FormData();
    fd.append('file', file, file.name);
    xhr.send(fd);
  });
}

export const api = {
  me: () => request<{ authenticated: boolean }>('/auth/me'),
  login: (password: string) => request<{ ok: true }>('/auth/login', { method: 'POST', body: JSON.stringify({ password }) }),
  logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
  meta: () => request<Meta>('/meta'),

  servers: () => request<Server[]>('/servers'),
  server: (id: string) => request<Server>(`/servers/${id}`),
  createServer: (body: Partial<ServerConfig>) => request<ServerConfig>('/servers', { method: 'POST', body: JSON.stringify(body) }),
  updateServer: (id: string, body: Partial<ServerConfig>) => request<ServerConfig>(`/servers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteServer: (id: string, purge: boolean) => request<ServerConfig>(`/servers/${id}?purge=${purge}`, { method: 'DELETE' }),
  start: (id: string) => request<{ ok: true }>(`/servers/${id}/start`, { method: 'POST' }),
  stop: (id: string) => request<{ ok: true }>(`/servers/${id}/stop`, { method: 'POST' }),
  kill: (id: string) => request<{ ok: true }>(`/servers/${id}/kill`, { method: 'POST' }),
  restart: (id: string) => request<{ ok: true }>(`/servers/${id}/restart`, { method: 'POST' }),

  mods: (id: string) => request<ModsResponse>(`/servers/${id}/mods`),
  uploadMods: (id: string, files: File[]) => {
    const fd = new FormData();
    for (const f of files) fd.append('files', f, f.name);
    return request<{ saved: string[] }>(`/servers/${id}/mods`, { method: 'POST', body: fd });
  },
  modsDownloadUrl: (id: string, includeDisabled = false) => `/api/servers/${id}/mods/download${includeDisabled ? '?disabled=1' : ''}`,
  toggleMod: (id: string, file: string, enabled: boolean) =>
    request<{ file: string; enabled: boolean }>(`/servers/${id}/mods/${encodeURIComponent(file)}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
  deleteMod: (id: string, file: string) => request<{ ok: true }>(`/servers/${id}/mods/${encodeURIComponent(file)}`, { method: 'DELETE' }),
  installModrinth: (id: string, projectId: string, versionId?: string) =>
    request<{ installed: { file: string; version: string }; requiredDependencies: string[] }>(`/servers/${id}/mods/modrinth`, {
      method: 'POST',
      body: JSON.stringify({ projectId, versionId }),
    }),
  modrinthProject: (projectId: string, loader: string, version: string) =>
    request<ModrinthProject>(`/modrinth/project/${projectId}?loader=${loader}&version=${version}`),

  searchModpacks: (provider: Provider, q: string, version: string, loader: string) =>
    request<{ total: number; hits: ModpackHit[] }>(`/modpacks/search?provider=${provider}&q=${encodeURIComponent(q)}&version=${version}&loader=${loader}`),
  resolveCurseForge: (ref: string) => request<ModpackHit>(`/modpacks/curseforge/resolve?ref=${encodeURIComponent(ref)}`),
  modpackFiles: (provider: Provider, packId: string, version: string, loader='') =>
    request<ModpackFile[]>(`/modpacks/${provider}/${encodeURIComponent(packId)}/files?version=${version}&loader=${loader}`),
  importModpack: (id: string, provider: Provider, packId: string, fileId: string | null, replace: boolean) =>
    request<Job>(`/servers/${id}/modpack/import`, { method: 'POST', body: JSON.stringify({ provider, packId, fileId, replace }) }),
  uploadModpack: (id: string, file: File, replace: boolean, onProgress?: (p: number) => void) =>
    upload<Job>(`/servers/${id}/modpack/upload?replace=${replace}`, file, onProgress),

  job: (jobId: string) => request<Job>(`/jobs/${jobId}`),
  jobs: (id: string) => request<Job[]>(`/servers/${id}/jobs`),

  world: (id: string) => request<WorldInfo>(`/servers/${id}/world`),
  worldDownloadUrl: (id: string) => `/api/servers/${id}/world/download`,
  uploadWorld: (id: string, file: File, onProgress?: (p: number) => void) => upload<Job>(`/servers/${id}/world/upload`, file, onProgress),
  regenerateWorld: (id: string, body: { seed?: string; levelType?: string; backupFirst: boolean }) =>
    request<Job>(`/servers/${id}/world/regenerate`, { method: 'POST', body: JSON.stringify(body) }),

  backups: (id: string) => request<Backup[]>(`/servers/${id}/backups`),
  createBackup: (id: string, name: string) => request<Job>(`/servers/${id}/backups`, { method: 'POST', body: JSON.stringify({ name }) }),
  backupDownloadUrl: (id: string, name: string) => `/api/servers/${id}/backups/${encodeURIComponent(name)}/download`,
  restoreBackup: (id: string, name: string) => request<Job>(`/servers/${id}/backups/${encodeURIComponent(name)}/restore`, { method: 'POST' }),
  renameBackup: (id: string, name: string, newName: string) =>
    request<{ name: string }>(`/servers/${id}/backups/${encodeURIComponent(name)}`, { method: 'PATCH', body: JSON.stringify({ name: newName }) }),
  deleteBackup: (id: string, name: string) => request<{ ok: true }>(`/servers/${id}/backups/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  searchModrinth: (q: string, loader: string, version: string) =>
    request<{ total: number; hits: ModrinthHit[] }>(`/modrinth/search?q=${encodeURIComponent(q)}&loader=${loader}&version=${version}`),
};

export function formatBytes(n: number): string {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export function uptime(iso: string | null): string {
  if (!iso) return '—';
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 48) return `${Math.floor(h / 24)} d`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

export const STATE_LABEL: Record<ServerState, string> = {
  online: 'Online',
  starting: 'Starting',
  unhealthy: 'Unhealthy',
  offline: 'Stopped',
};
