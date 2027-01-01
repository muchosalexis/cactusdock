import crypto from 'node:crypto';

const jobs = new Map();
const MAX_LOG = 500;
const TTL_MS = 30 * 60 * 1000;

/**
 * Minimal in-memory job registry for long-running tasks (modpack import, backups…).
 * Frontend polls GET /api/jobs/:id.
 */
export function createJob(serverId, kind, runner) {
  const id = crypto.randomBytes(8).toString('hex');
  const job = {
    id,
    serverId,
    kind,
    status: 'running',
    progress: 0,
    log: [],
    result: null,
    error: null,
    createdAt: new Date().toISOString(),
    finishedAt: null,
  };
  jobs.set(id, job);

  const ctx = {
    log(text, level = 'info') {
      job.log.push({ t: Date.now(), level, text });
      if (job.log.length > MAX_LOG) job.log.splice(0, job.log.length - MAX_LOG);
    },
    progress(p) {
      job.progress = Math.max(0, Math.min(100, Math.round(p)));
    },
  };

  Promise.resolve()
    .then(() => runner(ctx))
    .then((result) => {
      job.status = 'done';
      job.progress = 100;
      job.result = result ?? null;
    })
    .catch((err) => {
      job.status = 'failed';
      job.error = err?.message || String(err);
      ctx.log(job.error, 'error');
    })
    .finally(() => {
      job.finishedAt = new Date().toISOString();
      setTimeout(() => jobs.delete(id), TTL_MS).unref();
    });

  return job;
}

export function getJob(id) {
  return jobs.get(id) || null;
}

export function listJobs(serverId) {
  return [...jobs.values()].filter((j) => j.serverId === serverId);
}

export function hasRunningJob(serverId, kind) {
  return [...jobs.values()].some((j) => j.serverId === serverId && j.status === 'running' && (!kind || j.kind === kind));
}
