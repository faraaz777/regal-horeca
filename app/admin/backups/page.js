'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import toast from 'react-hot-toast';
import { DatabaseBackup, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { adminFetch, adminJson } from '@/lib/client/adminFetch';
import { todayStamp } from '@/lib/client/backupFormat';
import BackupsHero, { deriveBackupStatus } from '@/components/admin/backups/BackupsHero';
import BackupList from '@/components/admin/backups/BackupList';
import { RunHistoryPanel, ConfigurationPanel } from '@/components/admin/backups/BackupSidePanels';
import {
  DeleteBackupDialog,
  RunBackupDialog,
  VerifyBackupDialog,
} from '@/components/admin/backups/BackupDialogs';

const fetcher = (url) => adminJson(url);

/** Re-render on an interval so relative times ("5 minutes ago") stay current. */
function useNow(intervalMs) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function PageSkeleton() {
  return (
    <div className="space-y-6" aria-hidden>
      <div className="h-[220px] animate-pulse rounded-2xl border border-gray-200 bg-white" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-8">
          <div className="h-16 animate-pulse rounded-xl border border-gray-200 bg-white" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[116px] animate-pulse rounded-2xl border border-gray-200 bg-white" />
          ))}
        </div>
        <div className="space-y-6 lg:col-span-4">
          <div className="h-56 animate-pulse rounded-2xl border border-gray-200 bg-white" />
          <div className="h-56 animate-pulse rounded-2xl border border-gray-200 bg-white" />
        </div>
      </div>
    </div>
  );
}

export default function BackupsPage() {
  const now = useNow(15000);
  const { data: meData } = useSWR('/api/auth/me', fetcher, { revalidateOnFocus: false });
  const role = meData?.user?.role;
  const allowed = role === 'super_admin';

  // Poll faster while something is running, or right after the user started a run.
  const [launchedAt, setLaunchedAt] = useState(0);
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    allowed ? '/api/admin/backups' : null,
    fetcher,
    {
      revalidateOnFocus: true,
      dedupingInterval: 3000,
      keepPreviousData: true,
      refreshInterval: (latest) => {
        const running =
          latest?.job?.status === 'running' ||
          (latest?.runs?.runs || []).some((r) => r.status === 'queued' || r.status === 'in_progress');
        if (running || (launchedAt && Date.now() - launchedAt < 120000)) return 4000;
        return 60000;
      },
    }
  );

  const [dialog, setDialog] = useState(null); // { type: 'run' | 'verify' | 'delete', backup? }
  const [submitting, setSubmitting] = useState(false);
  const [busyName, setBusyName] = useState('');

  const baseStatus = useMemo(() => deriveBackupStatus(data), [data]);

  // Between "start" and GitHub reporting a queued run there is a short gap — bridge it.
  const status = useMemo(() => {
    if (!baseStatus) return null;
    if (!launchedAt || baseStatus.key === 'running') return baseStatus;
    const finishedSince =
      baseStatus.latest?.finishedAt && new Date(baseStatus.latest.finishedAt).getTime() > launchedAt;
    if (finishedSince || now - launchedAt > 45000) return baseStatus;
    return {
      ...baseStatus,
      key: 'running',
      label: 'Starting',
      title: 'Backup is starting',
      body: 'Waiting for the run to be picked up. This page updates automatically.',
    };
  }, [baseStatus, launchedAt, now]);

  const backups = useMemo(() => data?.backups || [], [data]);
  const keep = data?.settings?.keep || 3;
  const timeZone = data?.settings?.timeZone;
  const completeBackups = useMemo(() => backups.filter((b) => b.complete), [backups]);
  const running = status?.key === 'running';

  const runPreview = useMemo(() => {
    if (!data) return { replacingToday: false, willRemove: null };
    const replacingToday = completeBackups.some((b) => b.date === todayStamp(timeZone));
    const willRemove =
      !replacingToday && completeBackups.length >= keep
        ? completeBackups[completeBackups.length - 1]?.date
        : null;
    return { replacingToday, willRemove };
  }, [data, completeBackups, keep, timeZone]);

  const startBackup = useCallback(async () => {
    setSubmitting(true);
    try {
      await adminJson('/api/admin/backups', { method: 'POST', body: JSON.stringify({}) });
      setLaunchedAt(Date.now());
      setDialog(null);
      toast.success('Backup started');
      mutate();
    } catch (err) {
      toast.error(err.message || 'Could not start backup');
    } finally {
      setSubmitting(false);
    }
  }, [mutate]);

  const deleteBackup = useCallback(async () => {
    const target = dialog?.backup;
    if (!target) return;
    setSubmitting(true);
    setBusyName(target.name);
    try {
      const res = await adminFetch(`/api/admin/backups/${encodeURIComponent(target.name)}`, {
        method: 'DELETE',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not delete backup');
      toast.success('Backup deleted');
      setDialog(null);
      await mutate();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
      setBusyName('');
    }
  }, [dialog, mutate]);

  if (meData && !allowed) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-gray-200 bg-white px-6 py-14 text-center shadow-sm">
        <ShieldAlert size={30} className="mx-auto text-gray-400" aria-hidden />
        <h1 className="mt-3 text-base font-semibold text-gray-900">Restricted</h1>
        <p className="mt-1 text-sm text-gray-500">Backups can only be managed by super admins.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Backups</h1>
          <p className="mt-1 text-sm text-gray-500">
            Automatic copies of your live database, stored on a separate cluster.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => mutate()}
            disabled={isValidating}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-60"
            aria-label="Refresh"
            title="Refresh"
          >
            <RefreshCw size={16} className={isValidating ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={() => setDialog({ type: 'run' })}
            disabled={!data?.configured || running || submitting}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {running ? (
              <Loader2 size={16} className="animate-spin" aria-hidden />
            ) : (
              <DatabaseBackup size={16} aria-hidden />
            )}
            {running ? 'Backing up…' : 'Back up now'}
          </button>
        </div>
      </header>

      {error && !data && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">
          <p className="font-semibold">Could not load backups</p>
          <p className="mt-0.5">{error.message}</p>
          <button
            type="button"
            onClick={() => mutate()}
            className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Try again
          </button>
        </div>
      )}

      {(!data && !error) || !status ? (
        isLoading || !meData ? <PageSkeleton /> : null
      ) : (
        <>
          <BackupsHero data={data} status={status} now={now} />

          <div className="grid items-start gap-6 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <BackupList
                backups={backups}
                keep={keep}
                retainDays={data.settings.retainDays}
                timeZone={timeZone}
                now={now}
                busyName={busyName}
                loading={isLoading}
                onVerify={(backup) => setDialog({ type: 'verify', backup })}
                onDelete={(backup) => setDialog({ type: 'delete', backup })}
                onRun={() => setDialog({ type: 'run' })}
                runDisabled={!data.configured || running}
              />
            </div>
            <aside className="space-y-6 lg:col-span-4">
              <RunHistoryPanel runs={data.runs} timeZone={timeZone} now={now} />
              <ConfigurationPanel settings={data.settings} />
            </aside>
          </div>
        </>
      )}

      {dialog?.type === 'run' && (
        <RunBackupDialog
          onClose={() => setDialog(null)}
          onConfirm={startBackup}
          submitting={submitting}
          replacingToday={runPreview.replacingToday}
          willRemove={runPreview.willRemove}
          viaGithub={Boolean(data?.settings?.githubConfigured)}
        />
      )}
      {dialog?.type === 'verify' && (
        <VerifyBackupDialog backup={dialog.backup} timeZone={timeZone} onClose={() => setDialog(null)} />
      )}
      {dialog?.type === 'delete' && (
        <DeleteBackupDialog
          backup={dialog.backup}
          isLastCopy={completeBackups.length === 1 && completeBackups[0].name === dialog.backup.name}
          submitting={submitting}
          onClose={() => setDialog(null)}
          onConfirm={deleteBackup}
        />
      )}
    </div>
  );
}
