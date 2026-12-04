'use client';

import {
  AlertTriangle,
  CalendarClock,
  CloudOff,
  DatabaseBackup,
  ExternalLink,
  Layers,
  Loader2,
  Settings2,
  ShieldCheck,
  Timer,
  XCircle,
  Clock3,
} from 'lucide-react';
import {
  formatDuration,
  formatShortDateTime,
  relativeTime,
} from '@/lib/client/backupFormat';

const TONES = {
  healthy: {
    icon: ShieldCheck,
    tile: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
    accent: 'bg-emerald-500',
    pill: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    dot: 'bg-emerald-500',
  },
  stale: {
    icon: AlertTriangle,
    tile: 'bg-amber-50 text-amber-600 ring-amber-100',
    accent: 'bg-amber-500',
    pill: 'bg-amber-50 text-amber-800 ring-amber-200',
    dot: 'bg-amber-500',
  },
  danger: {
    icon: XCircle,
    tile: 'bg-red-50 text-red-600 ring-red-100',
    accent: 'bg-red-500',
    pill: 'bg-red-50 text-red-700 ring-red-200',
    dot: 'bg-red-500',
  },
  unreachable: {
    icon: CloudOff,
    tile: 'bg-red-50 text-red-600 ring-red-100',
    accent: 'bg-red-500',
    pill: 'bg-red-50 text-red-700 ring-red-200',
    dot: 'bg-red-500',
  },
  running: {
    icon: Loader2,
    tile: 'bg-sky-50 text-sky-600 ring-sky-100',
    accent: 'bg-sky-500',
    pill: 'bg-sky-50 text-sky-700 ring-sky-200',
    dot: 'bg-sky-500',
  },
  neutral: {
    icon: DatabaseBackup,
    tile: 'bg-gray-100 text-gray-500 ring-gray-200',
    accent: 'bg-gray-300',
    pill: 'bg-gray-100 text-gray-600 ring-gray-200',
    dot: 'bg-gray-400',
  },
  unconfigured: {
    icon: Settings2,
    tile: 'bg-gray-100 text-gray-500 ring-gray-200',
    accent: 'bg-gray-300',
    pill: 'bg-gray-100 text-gray-600 ring-gray-200',
    dot: 'bg-gray-400',
  },
};

/** Collapse the raw overview into one headline state. */
export function deriveBackupStatus(data) {
  if (!data) return null;
  const runs = data.runs?.runs || [];
  const activeRun = runs.find((r) => r.status === 'queued' || r.status === 'in_progress') || null;
  const job = data.job || { status: 'idle' };
  const latest = (data.backups || []).find((b) => b.complete) || null;
  const lastRun = runs[0] || null;

  if (!data.configured) {
    return {
      key: 'unconfigured',
      label: 'Not configured',
      title: 'Backups are not set up yet',
      body: 'Add BACKUP_MONGODB_URI to the server environment to choose where backups are stored.',
      activeRun: null,
      latest,
    };
  }
  if (job.status === 'running' || activeRun) {
    return {
      key: 'running',
      label: 'In progress',
      title: 'Backup in progress',
      body:
        job.status === 'running'
          ? 'Copying collections to the backup cluster. This page updates automatically.'
          : 'Running on GitHub Actions. This page updates automatically.',
      activeRun,
      latest,
    };
  }
  if (data.health?.state === 'unreachable') {
    return {
      key: 'unreachable',
      label: 'Unreachable',
      title: 'Cannot reach the backup cluster',
      body: data.error || 'Check BACKUP_MONGODB_URI and the cluster network access list.',
      activeRun: null,
      latest,
    };
  }
  const lastRunFailed =
    lastRun?.status === 'completed' &&
    ['failure', 'timed_out', 'cancelled'].includes(lastRun.conclusion) &&
    (!latest?.finishedAt || new Date(lastRun.finishedAt) > new Date(latest.finishedAt));
  if (lastRunFailed) {
    return {
      key: 'danger',
      label: 'Last run failed',
      title: 'The last backup run failed',
      body: latest
        ? 'Your most recent finished backup is still safe. Open the run on GitHub to see what went wrong.'
        : 'No finished backup exists yet. Open the run on GitHub to see what went wrong.',
      activeRun: null,
      failedRun: lastRun,
      latest,
    };
  }
  if (job.status === 'failed') {
    return {
      key: 'danger',
      label: 'Last run failed',
      title: 'The last backup run failed',
      body: job.error || 'See the log below.',
      activeRun: null,
      latest,
    };
  }
  if (!latest) {
    return {
      key: 'neutral',
      label: 'No backups',
      title: 'No backups yet',
      body: 'Run your first backup now, or wait for the next scheduled run.',
      activeRun: null,
      latest: null,
    };
  }
  if (data.health?.state === 'stale') {
    return {
      key: 'stale',
      label: 'Overdue',
      title: 'Backup is overdue',
      body: 'The newest backup is older than expected for a daily schedule.',
      activeRun: null,
      latest,
    };
  }
  return {
    key: 'healthy',
    label: 'Healthy',
    title: 'Backups are up to date',
    body: 'The newest backup is recent and the schedule is on track.',
    activeRun: null,
    latest,
  };
}

function Stat({ icon: Icon, label, value, hint }) {
  return (
    <div className="px-4 py-3.5 sm:px-5 min-w-0">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
        <Icon size={13} className="text-gray-400 shrink-0" aria-hidden />
        <span className="truncate">{label}</span>
      </div>
      <p className="mt-1 text-base font-semibold text-gray-900 tabular-nums truncate">{value}</p>
      {hint ? <p className="text-xs text-gray-500 mt-0.5 truncate">{hint}</p> : null}
    </div>
  );
}

export default function BackupsHero({ data, status, now }) {
  const tone = TONES[status.key] || TONES.neutral;
  const Icon = tone.icon;
  const tz = data.settings?.timeZone;
  const { keep } = data.settings;
  const completeCount = (data.backups || []).filter((b) => b.complete).length;
  const latest = status.latest;
  const job = data.job;

  return (
    <section className="relative overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
      <span className={`absolute inset-y-0 left-0 w-1 ${tone.accent}`} aria-hidden />

      <div className="flex flex-col gap-4 p-5 sm:p-6 pl-6 sm:pl-7 sm:flex-row sm:items-center">
        <div
          className={`h-14 w-14 shrink-0 rounded-2xl ring-4 flex items-center justify-center ${tone.tile}`}
        >
          <Icon size={26} className={status.key === 'running' ? 'animate-spin' : ''} aria-hidden />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight">{status.title}</h2>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${tone.pill}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden />
              {status.label}
            </span>
          </div>
          <p className="mt-1 text-sm text-gray-600 max-w-2xl">{status.body}</p>
        </div>

        {(status.activeRun?.url || status.failedRun?.url) && (
          <a
            href={status.activeRun?.url || status.failedRun?.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            View on GitHub
            <ExternalLink size={13} aria-hidden />
          </a>
        )}
      </div>

      {status.key === 'running' && (
        <div className="px-6 sm:px-7 pb-5 -mt-1">
          <style>{`@keyframes bk-slide{0%{transform:translateX(-110%)}100%{transform:translateX(320%)}}`}</style>
          <div
            className="relative h-1.5 w-full overflow-hidden rounded-full bg-sky-100"
            role="progressbar"
            aria-label="Backup in progress"
          >
            <span
              className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-sky-500"
              style={{ animation: 'bk-slide 1.4s ease-in-out infinite' }}
            />
          </div>
          {job?.status === 'running' && job.log?.length > 0 && (
            <pre className="mt-3 max-h-36 overflow-y-auto rounded-lg bg-gray-900 p-3 text-[11px] leading-relaxed text-gray-100 font-mono whitespace-pre-wrap">
              {job.log.join('\n')}
            </pre>
          )}
        </div>
      )}

      {status.key === 'danger' && job?.status === 'failed' && job.log?.length > 0 && (
        <div className="px-6 sm:px-7 pb-5 -mt-1">
          <pre className="max-h-36 overflow-y-auto rounded-lg bg-gray-900 p-3 text-[11px] leading-relaxed text-gray-100 font-mono whitespace-pre-wrap">
            {job.log.join('\n')}
          </pre>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-gray-100 border-t border-gray-100 bg-gray-50/50">
        <Stat
          icon={Clock3}
          label="Last backup"
          value={latest ? relativeTime(latest.finishedAt, now) : 'Never'}
          hint={latest ? formatShortDateTime(latest.finishedAt, tz) : 'Nothing stored yet'}
        />
        <Stat
          icon={CalendarClock}
          label="Next scheduled"
          value={relativeTime(data.nextRunAt, now)}
          hint={`${data.settings.schedule}`}
        />
        <Stat
          icon={Timer}
          label="Last duration"
          value={latest ? formatDuration(latest.durationMs) : '—'}
          hint={latest?.trigger ? (latest.trigger === 'scheduled' ? 'Scheduled run' : 'Manual run') : ' '}
        />
        <Stat
          icon={Layers}
          label="Stored"
          value={`${completeCount} of ${keep}`}
          hint={`Kept up to ${data.settings.retainDays} days`}
        />
      </div>
    </section>
  );
}
