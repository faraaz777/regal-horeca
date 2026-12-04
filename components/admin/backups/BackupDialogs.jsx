'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Loader2,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { dayParts, formatDateTime, formatNumber } from '@/lib/client/backupFormat';

function Shell({ onClose, busy = false, labelledBy, wide = false, children }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/50 p-4 backdrop-blur-[1px]"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={`flex max-h-[88vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 ${
          wide ? 'max-w-3xl' : 'max-w-md'
        }`}
      >
        {children}
      </div>
    </div>
  );
}

function Footer({ children }) {
  return (
    <div className="flex flex-col-reverse gap-2 border-t border-gray-100 bg-gray-50 px-5 py-4 sm:flex-row sm:justify-end">
      {children}
    </div>
  );
}

const SECONDARY_BTN =
  'inline-flex items-center justify-center rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50';

/* ------------------------------------------------------------------ */

export function RunBackupDialog({ onClose, onConfirm, submitting, replacingToday, willRemove, viaGithub }) {
  return (
    <Shell onClose={onClose} busy={submitting} labelledBy="run-backup-title">
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-start gap-3">
          <div className="shrink-0 rounded-xl bg-emerald-50 p-2.5 text-emerald-600">
            <DatabaseBackup size={20} aria-hidden />
          </div>
          <div className="min-w-0">
            <h3 id="run-backup-title" className="text-base font-bold text-gray-900">
              Back up now?
            </h3>
            <p className="mt-1 text-sm text-gray-600">
              Every collection in the live database is copied to the backup cluster.
              {viaGithub
                ? ' The copy runs on GitHub Actions, so it keeps going even if you close this page.'
                : ' The copy runs on this server.'}
            </p>
          </div>
        </div>

        {(replacingToday || willRemove) && (
          <ul className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
            {replacingToday && (
              <li className="flex gap-2">
                <AlertTriangle size={14} className="mt-px shrink-0" aria-hidden />
                <span>
                  Today&apos;s backup already exists and will be replaced by this one.
                </span>
              </li>
            )}
            {willRemove && (
              <li className="flex gap-2">
                <AlertTriangle size={14} className="mt-px shrink-0" aria-hidden />
                <span>
                  All backup slots are in use. When this finishes, the oldest backup (
                  {dayParts(willRemove).long}) is removed.
                </span>
              </li>
            )}
          </ul>
        )}
      </div>
      <Footer>
        <button type="button" className={SECONDARY_BTN} onClick={onClose} disabled={submitting}>
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={submitting}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {submitting && <Loader2 size={15} className="animate-spin" aria-hidden />}
          Start backup
        </button>
      </Footer>
    </Shell>
  );
}

/* ------------------------------------------------------------------ */

export function DeleteBackupDialog({ backup, isLastCopy, onClose, onConfirm, submitting }) {
  const parts = dayParts(backup.date);
  return (
    <Shell onClose={onClose} busy={submitting} labelledBy="delete-backup-title">
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-start gap-3">
          <div className="shrink-0 rounded-xl bg-red-50 p-2.5 text-red-600">
            <Trash2 size={20} aria-hidden />
          </div>
          <div className="min-w-0">
            <h3 id="delete-backup-title" className="text-base font-bold text-gray-900">
              Delete backup from {parts.long}?
            </h3>
            <p className="mt-1 text-sm text-gray-600">
              <code className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-mono">{backup.name}</code>{' '}
              will be permanently removed from the backup cluster. This cannot be undone.
            </p>
          </div>
        </div>
        {isLastCopy && (
          <p className="mt-4 flex gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800">
            <AlertTriangle size={14} className="mt-px shrink-0" aria-hidden />
            This is your only finished backup. You will have no restore point until the next run.
          </p>
        )}
      </div>
      <Footer>
        <button type="button" className={SECONDARY_BTN} onClick={onClose} disabled={submitting}>
          Keep it
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={submitting}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
        >
          {submitting && <Loader2 size={15} className="animate-spin" aria-hidden />}
          Delete backup
        </button>
      </Footer>
    </Shell>
  );
}

/* ------------------------------------------------------------------ */

function DriftCell({ value }) {
  if (!value) return <span className="text-gray-400">—</span>;
  const up = value > 0;
  return (
    <span className={`tabular-nums font-medium ${up ? 'text-emerald-700' : 'text-amber-700'}`}>
      {up ? '+' : '−'}
      {formatNumber(Math.abs(value))}
    </span>
  );
}

export function VerifyBackupDialog({ backup, timeZone, onClose }) {
  const [state, setState] = useState({ status: 'loading', result: null, error: '' });
  const [changedOnly, setChangedOnly] = useState(false);

  useEffect(() => {
    let cancelled = false;
    adminJson(`/api/admin/backups/${encodeURIComponent(backup.name)}/verify`, { method: 'POST' })
      .then((result) => !cancelled && setState({ status: 'done', result, error: '' }))
      .catch((err) =>
        !cancelled && setState({ status: 'error', result: null, error: err.message || 'Verification failed' })
      );
    return () => {
      cancelled = true;
    };
  }, [backup.name]);

  const { result } = state;
  const rows = useMemo(() => {
    if (!result) return [];
    return changedOnly ? result.collections.filter((r) => r.drift !== 0 || !r.intact) : result.collections;
  }, [result, changedOnly]);
  const changedCount = result ? result.collections.filter((r) => r.drift !== 0).length : 0;
  const brokenCount = result ? result.collections.filter((r) => !r.intact).length : 0;

  return (
    <Shell onClose={onClose} labelledBy="verify-backup-title" wide>
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="shrink-0 rounded-xl bg-emerald-50 p-2.5 text-emerald-600">
            <ShieldCheck size={20} aria-hidden />
          </div>
          <div className="min-w-0">
            <h3 id="verify-backup-title" className="text-base font-bold text-gray-900">
              Verify backup
            </h3>
            <p className="text-sm text-gray-500">
              {dayParts(backup.date).long} · compares counts only, nothing is changed
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          aria-label="Close"
        >
          <X size={18} />
        </button>
      </div>

      {state.status === 'loading' && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-sm text-gray-500">
          <Loader2 size={26} className="animate-spin text-emerald-600" aria-hidden />
          Counting documents in the backup and the live database…
        </div>
      )}

      {state.status === 'error' && (
        <div className="px-5 py-10 text-center">
          <XCircle size={30} className="mx-auto text-red-500" aria-hidden />
          <p className="mt-3 text-sm font-medium text-gray-900">Could not verify this backup</p>
          <p className="mt-1 text-sm text-gray-500">{state.error}</p>
        </div>
      )}

      {state.status === 'done' && result && (
        <>
          <div className="grid gap-3 border-b border-gray-100 bg-gray-50/60 px-5 py-4 sm:grid-cols-2">
            <div
              className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 ${
                result.integrityOk ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'
              }`}
            >
              {result.integrityOk ? (
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden />
              ) : (
                <XCircle size={18} className="mt-0.5 shrink-0 text-red-600" aria-hidden />
              )}
              <div>
                <p className={`text-sm font-semibold ${result.integrityOk ? 'text-emerald-900' : 'text-red-900'}`}>
                  {result.integrityOk ? 'Backup is intact' : `${brokenCount} collection${brokenCount === 1 ? '' : 's'} do not match`}
                </p>
                <p className={`text-xs ${result.integrityOk ? 'text-emerald-800' : 'text-red-800'}`}>
                  {result.integrityOk
                    ? 'Every collection still has the document count recorded when it was copied.'
                    : 'Some collections differ from the counts recorded at backup time. Run a fresh backup.'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white px-3.5 py-3">
              <DatabaseBackup size={18} className="mt-0.5 shrink-0 text-gray-400" aria-hidden />
              <div>
                <p className="text-sm font-semibold text-gray-900">
                  {changedCount === 0
                    ? 'Live data matches this backup'
                    : `${changedCount} collection${changedCount === 1 ? '' : 's'} changed since`}
                </p>
                <p className="text-xs text-gray-500">
                  {formatNumber(result.totals.backup)} docs in backup · {formatNumber(result.totals.live)} live
                  {backup.finishedAt ? ` · taken ${formatDateTime(backup.finishedAt, timeZone)}` : ''}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 px-5 pt-3">
            <p className="text-xs text-gray-500">
              Differences from live are normal when data changed after the backup.
            </p>
            <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-gray-700">
              <input
                type="checkbox"
                checked={changedOnly}
                onChange={(e) => setChangedOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
              />
              Changed only
            </label>
          </div>

          <div className="mt-2 min-h-0 flex-1 overflow-auto px-5 pb-4">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-gray-200 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  <th className="py-2 pr-3">Collection</th>
                  <th className="py-2 pr-3 text-right">Backup</th>
                  <th className="py-2 pr-3 text-right">Live</th>
                  <th className="py-2 pr-3 text-right">Change</th>
                  <th className="py-2 text-right">Integrity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-sm text-gray-500">
                      Nothing has changed since this backup.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.name} className="hover:bg-gray-50/70">
                      <td className="py-2 pr-3 font-mono text-xs text-gray-800">{row.name}</td>
                      <td className="py-2 pr-3 text-right tabular-nums text-gray-700">{formatNumber(row.backup)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums text-gray-700">{formatNumber(row.live)}</td>
                      <td className="py-2 pr-3 text-right">
                        <DriftCell value={row.drift} />
                      </td>
                      <td className="py-2 text-right">
                        {row.intact ? (
                          <CheckCircle2 size={15} className="ml-auto text-emerald-500" aria-label="Intact" />
                        ) : (
                          <XCircle size={15} className="ml-auto text-red-500" aria-label="Mismatch" />
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Footer>
        <button type="button" className={SECONDARY_BTN} onClick={onClose}>
          Close
        </button>
      </Footer>
    </Shell>
  );
}
