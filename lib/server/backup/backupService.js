import 'server-only';

import {
  getBackupConfig,
  uriHost,
  listBackups,
  connectTarget,
  runBackup,
  deleteBackup,
  verifyBackup,
  addDays,
} from '@/lib/server/backup/backupCore.mjs';
import { logAudit } from '@/lib/server/audit/logAudit';

/**
 * Must match `.github/workflows/mongo-backup.yml` (cron: '30 20 * * *').
 * 20:30 UTC = 02:00 IST.
 */
export const BACKUP_SCHEDULE = Object.freeze({
  label: 'Daily at 02:00 IST',
  hourUtc: 20,
  minuteUtc: 30,
  workflowFile: 'mongo-backup.yml',
});

/** A daily job is "healthy" while the newest finished copy is under this age. */
const HEALTHY_MAX_AGE_MS = 30 * 60 * 60 * 1000;

export function backupConfig() {
  return getBackupConfig(process.env);
}

export function nextScheduledRun(now = new Date()) {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), BACKUP_SCHEDULE.hourUtc, BACKUP_SCHEDULE.minuteUtc)
  );
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/* ------------------------------------------------------------------ */
/* GitHub Actions (optional)                                           */
/* ------------------------------------------------------------------ */

function githubSettings() {
  const token = process.env.BACKUP_GITHUB_TOKEN || '';
  const repo = process.env.BACKUP_GITHUB_REPO || '';
  const ref = process.env.BACKUP_GITHUB_REF || 'main';
  return { token, repo, ref, configured: Boolean(token && repo) };
}

async function github(path, init = {}) {
  const { token } = githubSettings();
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  return res;
}

export async function listWorkflowRuns(limit = 8) {
  const { repo, configured } = githubSettings();
  if (!configured) return { configured: false, runs: [], error: null };
  try {
    const res = await github(
      `/repos/${repo}/actions/workflows/${BACKUP_SCHEDULE.workflowFile}/runs?per_page=${limit}`
    );
    if (!res.ok) {
      return { configured: true, runs: [], error: `GitHub responded ${res.status}` };
    }
    const data = await res.json();
    const runs = (data.workflow_runs || []).map((run) => {
      const started = run.run_started_at || run.created_at;
      const finished = run.status === 'completed' ? run.updated_at : null;
      return {
        id: run.id,
        status: run.status,
        conclusion: run.conclusion,
        event: run.event,
        createdAt: run.created_at,
        startedAt: started,
        finishedAt: finished,
        durationMs: finished ? new Date(finished) - new Date(started) : null,
        url: run.html_url,
      };
    });
    return { configured: true, runs, error: null };
  } catch (err) {
    return { configured: true, runs: [], error: err.message || 'Could not reach GitHub' };
  }
}

async function dispatchWorkflow() {
  const { repo, ref } = githubSettings();
  const res = await github(
    `/repos/${repo}/actions/workflows/${BACKUP_SCHEDULE.workflowFile}/dispatches`,
    { method: 'POST', body: JSON.stringify({ ref }) }
  );
  if (res.status !== 204) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub refused the request (${res.status}). ${text.slice(0, 160)}`.trim());
  }
}

/* ------------------------------------------------------------------ */
/* In-process job (self-hosted / local)                                */
/* ------------------------------------------------------------------ */

function jobStore() {
  if (!globalThis.__regalBackupJob) globalThis.__regalBackupJob = { status: 'idle', log: [] };
  return globalThis.__regalBackupJob;
}

export function currentJob() {
  const job = jobStore();
  return {
    status: job.status,
    startedAt: job.startedAt || null,
    finishedAt: job.finishedAt || null,
    error: job.error || null,
    log: job.log.slice(-40),
  };
}

function startLocalJob({ actor, request }) {
  const job = jobStore();
  Object.assign(job, {
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
    log: [],
  });
  const config = backupConfig();
  runBackup(config, {
    trigger: 'manual',
    log: (line) => job.log.push(`${new Date().toISOString().slice(11, 19)}  ${line}`),
  })
    .then(async (result) => {
      job.status = 'succeeded';
      job.finishedAt = new Date().toISOString();
      await logAudit({
        actorId: actor.userId,
        actorRole: actor.role,
        action: 'backup.completed',
        entityType: 'Backup',
        after: { backupName: result.backupName, totalDocs: result.totalDocs, dropped: result.dropped },
        request,
      });
    })
    .catch((err) => {
      job.status = 'failed';
      job.error = err.message || 'Backup failed';
      job.finishedAt = new Date().toISOString();
    });
}

/**
 * Start a manual backup.
 * Prefers GitHub Actions (no serverless time limit). Falls back to running
 * in this process, which only works on a long-lived server.
 */
export async function requestBackupRun({ actor, request }) {
  const config = backupConfig();
  if (!config.sourceUri || !config.targetUri) {
    const err = new Error('Backups are not configured. Set BACKUP_MONGODB_URI.');
    err.status = 400;
    throw err;
  }

  await logAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'backup.requested',
    entityType: 'Backup',
    request,
  });

  if (githubSettings().configured) {
    await dispatchWorkflow();
    return { mode: 'github' };
  }

  if (process.env.VERCEL) {
    const err = new Error(
      'This host cannot run a full backup inside a request. Set BACKUP_GITHUB_TOKEN and BACKUP_GITHUB_REPO so the page can start the GitHub workflow.'
    );
    err.status = 400;
    throw err;
  }

  if (jobStore().status === 'running') {
    const err = new Error('A backup is already running.');
    err.status = 409;
    throw err;
  }
  startLocalJob({ actor, request });
  return { mode: 'local' };
}

/* ------------------------------------------------------------------ */
/* Overview / actions                                                  */
/* ------------------------------------------------------------------ */

export async function getBackupOverview() {
  const config = backupConfig();
  const github = githubSettings();
  const base = {
    configured: Boolean(config.sourceUri && config.targetUri),
    settings: {
      sourceHost: uriHost(config.sourceUri),
      targetHost: uriHost(config.targetUri),
      prefix: config.prefix,
      keep: config.keep,
      retainDays: config.retainDays,
      schedule: BACKUP_SCHEDULE.label,
      timeZone: config.timeZone,
      githubConfigured: github.configured,
      githubRepo: github.configured ? github.repo : null,
    },
    nextRunAt: nextScheduledRun().toISOString(),
    job: currentJob(),
  };
  if (!base.configured) {
    return { ...base, backups: [], health: { state: 'unconfigured' }, runs: { configured: github.configured, runs: [], error: null } };
  }

  let client;
  try {
    client = await connectTarget(config);
    const [backups, runs] = await Promise.all([listBackups(client, config.prefix), listWorkflowRuns()]);

    const complete = backups.filter((b) => b.complete);
    const latest = complete[0] || null;
    const ageMs = latest?.finishedAt ? Date.now() - new Date(latest.finishedAt).getTime() : null;
    let state = 'none';
    if (latest) state = ageMs != null && ageMs > HEALTHY_MAX_AGE_MS ? 'stale' : 'healthy';

    return {
      ...base,
      backups: backups.map((b) => ({ ...b, expiresOn: addDays(b.date, config.retainDays) })),
      health: { state, latestName: latest?.name || null, ageMs },
      runs,
    };
  } catch (err) {
    return {
      ...base,
      backups: [],
      health: { state: 'unreachable' },
      error: err.message || 'Could not reach the backup cluster',
      runs: { configured: github.configured, runs: [], error: null },
    };
  } finally {
    await client?.close().catch(() => {});
  }
}

export async function removeBackup({ name, actor, request }) {
  const config = backupConfig();
  await deleteBackup(config, name);
  await logAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'backup.deleted',
    entityType: 'Backup',
    before: { name },
    request,
  });
}

export async function checkBackup({ name }) {
  return verifyBackup(backupConfig(), name);
}
