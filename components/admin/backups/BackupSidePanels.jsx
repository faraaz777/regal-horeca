'use client';

import {
  CheckCircle2,
  CircleDashed,
  ExternalLink,
  Github,
  Loader2,
  Server,
  XCircle,
  History,
  SlidersHorizontal,
} from 'lucide-react';
import {
  formatDuration,
  formatShortDateTime,
  relativeTime,
} from '@/lib/client/backupFormat';

function PanelCard({ icon: Icon, title, action, children }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2 min-w-0">
          <Icon size={16} className="text-gray-400 shrink-0" aria-hidden />
          <h2 className="text-sm font-semibold text-gray-900 truncate">{title}</h2>
        </div>
        {action}
      </header>
      <div className="px-4 py-4 sm:px-5">{children}</div>
    </section>
  );
}

function runPresentation(run) {
  if (run.status === 'queued') {
    return { icon: CircleDashed, color: 'text-gray-400', label: 'Queued', spin: false };
  }
  if (run.status === 'in_progress') {
    return { icon: Loader2, color: 'text-sky-500', label: 'Running', spin: true };
  }
  if (run.conclusion === 'success') {
    return {
      icon: CheckCircle2,
      color: 'text-emerald-500',
      label: `Succeeded${run.durationMs != null ? ` in ${formatDuration(run.durationMs)}` : ''}`,
      spin: false,
    };
  }
  if (run.conclusion === 'cancelled') {
    return { icon: XCircle, color: 'text-gray-400', label: 'Cancelled', spin: false };
  }
  return {
    icon: XCircle,
    color: 'text-red-500',
    label: run.conclusion === 'timed_out' ? 'Timed out' : 'Failed',
    spin: false,
  };
}

export function RunHistoryPanel({ runs, timeZone, now }) {
  const list = runs?.runs || [];

  return (
    <PanelCard icon={History} title="Run history">
      {!runs?.configured ? (
        <div className="text-sm text-gray-600">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-gray-100 text-gray-500">
            <Github size={18} aria-hidden />
          </div>
          <p className="font-medium text-gray-900">History is not connected</p>
          <p className="mt-1 text-gray-500">
            Add these to the server environment to see every scheduled run here and to start backups
            from this page:
          </p>
          <ul className="mt-3 space-y-1.5">
            {['BACKUP_GITHUB_TOKEN', 'BACKUP_GITHUB_REPO'].map((key) => (
              <li key={key}>
                <code className="rounded-md bg-gray-100 px-2 py-1 text-[11px] font-mono text-gray-700">
                  {key}
                </code>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-gray-500">
            The token needs read and write access to Actions on the repository.
          </p>
        </div>
      ) : runs.error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">
          Could not load runs: {runs.error}
        </p>
      ) : list.length === 0 ? (
        <p className="text-sm text-gray-500">No runs yet. The first one appears after the next schedule.</p>
      ) : (
        <ol className="relative space-y-4">
          <span className="absolute left-[9px] top-2 bottom-2 w-px bg-gray-200" aria-hidden />
          {list.map((run) => {
            const p = runPresentation(run);
            const Icon = p.icon;
            return (
              <li key={run.id} className="relative flex items-start gap-3">
                <span className="relative z-10 mt-0.5 rounded-full bg-white">
                  <Icon size={20} className={`${p.color} ${p.spin ? 'animate-spin' : ''}`} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-gray-900">
                      {run.event === 'schedule' ? 'Scheduled run' : 'Manual run'}
                    </p>
                    <a
                      href={run.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-gray-400 hover:text-gray-700"
                      aria-label="Open run on GitHub"
                      title="Open on GitHub"
                    >
                      <ExternalLink size={13} />
                    </a>
                  </div>
                  <p className="text-xs text-gray-600">{p.label}</p>
                  <p className="text-[11px] text-gray-400" title={formatShortDateTime(run.createdAt, timeZone)}>
                    {relativeTime(run.createdAt, now)} · {formatShortDateTime(run.createdAt, timeZone)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </PanelCard>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
      <dt className="text-xs font-medium text-gray-500 shrink-0">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium text-gray-900 break-words">{children}</dd>
    </div>
  );
}

export function ConfigurationPanel({ settings }) {
  return (
    <PanelCard icon={SlidersHorizontal} title="Configuration">
      <dl className="divide-y divide-gray-100">
        <Row label="Live database">
          <span className="inline-flex items-center gap-1.5">
            <Server size={13} className="text-gray-400" aria-hidden />
            <span className="font-mono text-xs">{settings.sourceHost || '—'}</span>
          </span>
        </Row>
        <Row label="Backup cluster">
          <span className="inline-flex items-center gap-1.5">
            <Server size={13} className="text-gray-400" aria-hidden />
            <span className="font-mono text-xs">{settings.targetHost || 'Not set'}</span>
          </span>
        </Row>
        <Row label="Schedule">{settings.schedule}</Row>
        <Row label="Keeps">{`${settings.keep} newest`}</Row>
        <Row label="Max age">{`${settings.retainDays} days`}</Row>
        <Row label="Started from">
          {settings.githubConfigured ? (
            <span title={settings.githubRepo}>GitHub Actions</span>
          ) : (
            'This server'
          )}
        </Row>
      </dl>
    </PanelCard>
  );
}
