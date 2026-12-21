'use client';

import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  CalendarClock,
  Check,
  ChevronDown,
  Copy,
  DatabaseBackup,
  HardDrive,
  Layers,
  Loader2,
  ShieldCheck,
  Timer,
  Trash2,
  FileStack,
} from 'lucide-react';
import {
  dayParts,
  formatBytes,
  formatDateTime,
  formatDuration,
  formatNumber,
  relativeTime,
} from '@/lib/client/backupFormat';

const COLLAPSED_ROWS = 8;

function Badge({ children, tone = 'gray' }) {
  const tones = {
    gray: 'bg-gray-100 text-gray-700 ring-gray-200',
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    amber: 'bg-amber-50 text-amber-800 ring-amber-200',
    sky: 'bg-sky-50 text-sky-700 ring-sky-200',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

function Meta({ icon: Icon, children, title }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-gray-600 tabular-nums" title={title}>
      <Icon size={13} className="text-gray-400 shrink-0" aria-hidden />
      {children}
    </span>
  );
}

function IconButton({ label, onClick, disabled, danger, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`h-8 w-8 inline-flex items-center justify-center rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
        danger
          ? 'border-gray-200 text-gray-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600'
          : 'border-gray-200 text-gray-500 hover:border-gray-300 hover:bg-gray-50 hover:text-gray-800'
      }`}
    >
      {children}
    </button>
  );
}

function CollectionBars({ collections }) {
  const [showAll, setShowAll] = useState(false);
  const rows = useMemo(
    () => [...collections].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    [collections]
  );
  const max = Math.max(1, ...rows.map((r) => r.count));
  const visible = showAll ? rows : rows.slice(0, COLLAPSED_ROWS);

  if (!rows.length) {
    return (
      <p className="text-xs text-gray-500">
        Per-collection counts were not recorded for this backup.
      </p>
    );
  }

  return (
    <div>
      <ul className="space-y-1.5">
        {visible.map((row) => (
          <li key={row.name} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 text-xs">
            <span className="truncate font-mono text-gray-700" title={row.name}>
              {row.name}
            </span>
            <span className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
              <span
                className="block h-full rounded-full bg-emerald-500/70"
                style={{ width: `${Math.max(row.count ? 2 : 0, (row.count / max) * 100)}%` }}
              />
            </span>
            <span className="w-16 text-right tabular-nums text-gray-600">{formatNumber(row.count)}</span>
          </li>
        ))}
      </ul>
      {rows.length > COLLAPSED_ROWS && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-3 text-xs font-semibold text-emerald-700 hover:text-emerald-900"
        >
          {showAll ? 'Show fewer' : `Show all ${rows.length} collections`}
        </button>
      )}
    </div>
  );
}

function BackupCard({
  backup,
  isLatest,
  now,
  timeZone,
  retainDays,
  keep,
  busyName,
  onVerify,
  onDelete,
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const parts = dayParts(backup.date);
  const incomplete = !backup.complete;
  const busy = busyName === backup.name;

  const copyName = async () => {
    try {
      await navigator.clipboard.writeText(backup.name);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy');
    }
  };

  return (
    <article
      className={`rounded-2xl border bg-white shadow-sm transition-shadow hover:shadow-md ${
        incomplete ? 'border-amber-200' : 'border-gray-200'
      }`}
    >
      <div className="flex items-start gap-4 p-4 sm:p-5">
        {/* Calendar tile */}
        <div
          className={`hidden sm:flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl border ${
            incomplete
              ? 'border-amber-200 bg-amber-50'
              : isLatest
                ? 'border-emerald-200 bg-emerald-50'
                : 'border-gray-200 bg-gray-50'
          }`}
          aria-hidden
        >
          <span
            className={`text-[10px] font-bold tracking-widest ${
              incomplete ? 'text-amber-700' : isLatest ? 'text-emerald-700' : 'text-gray-500'
            }`}
          >
            {parts.month}
          </span>
          <span className="text-2xl font-bold leading-none text-gray-900 tabular-nums">{parts.day}</span>
          <span className="text-[10px] font-medium text-gray-500 mt-0.5">{parts.weekday}</span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <h3 className="text-sm sm:text-base font-semibold text-gray-900">
              {parts.long}
              <span className="ml-2 text-xs font-normal text-gray-500">
                {backup.finishedAt ? relativeTime(backup.finishedAt, now) : ''}
              </span>
            </h3>
            {isLatest && !incomplete && <Badge tone="emerald">Latest</Badge>}
            {incomplete ? (
              <Badge tone="amber">Unfinished</Badge>
            ) : (
              <Badge tone="gray">
                <Check size={11} aria-hidden /> Complete
              </Badge>
            )}
            {backup.trigger && (
              <Badge tone={backup.trigger === 'scheduled' ? 'sky' : 'gray'}>
                {backup.trigger === 'scheduled' ? 'Scheduled' : 'Manual'}
              </Badge>
            )}
          </div>

          <div className="mt-1 flex items-center gap-1.5">
            <code className="text-[11px] text-gray-500 font-mono truncate">{backup.name}</code>
            <button
              type="button"
              onClick={copyName}
              className="text-gray-400 hover:text-gray-700"
              aria-label="Copy database name"
              title="Copy database name"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
            </button>
          </div>

          {incomplete ? (
            <p className="mt-3 text-xs text-amber-800">
              This copy never finished, so it is not counted as a backup. It is removed automatically
              on the next run.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5">
              <Meta icon={FileStack} title="Documents">
                {formatNumber(backup.totalDocs)} docs
              </Meta>
              <Meta icon={Layers} title="Collections">
                {backup.collections.length || backup.collectionCount} collections
              </Meta>
              <Meta icon={HardDrive} title="Size on disk">
                {formatBytes(backup.sizeOnDisk)}
              </Meta>
              <Meta icon={Timer} title="How long the copy took">
                {formatDuration(backup.durationMs)}
              </Meta>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!incomplete && (
            <IconButton label="Verify backup" onClick={() => onVerify(backup)} disabled={busy}>
              <ShieldCheck size={15} />
            </IconButton>
          )}
          <IconButton label="Delete backup" onClick={() => onDelete(backup)} disabled={busy} danger>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
          </IconButton>
          {!incomplete && (
            <IconButton
              label={open ? 'Hide collections' : 'Show collections'}
              onClick={() => setOpen((v) => !v)}
            >
              <ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
            </IconButton>
          )}
        </div>
      </div>

      {open && !incomplete && (
        <div className="border-t border-gray-100 bg-gray-50/60 px-4 py-4 sm:px-5 rounded-b-2xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              Documents per collection
            </p>
            <p className="text-[11px] text-gray-500">
              Finished {formatDateTime(backup.finishedAt, timeZone)}
              {backup.sourceDatabase ? ` · from ${backup.sourceDatabase}` : ''}
            </p>
          </div>
          <CollectionBars collections={backup.collections} />
        </div>
      )}

      {!incomplete && (
        <div className="flex items-center gap-1.5 border-t border-gray-100 px-4 py-2.5 sm:px-5 text-[11px] text-gray-500">
          <CalendarClock size={12} className="text-gray-400" aria-hidden />
          Removed automatically after {backup.expiresOn ? dayParts(backup.expiresOn).long : `${retainDays} days`}
          , or once {keep} newer backups exist.
        </div>
      )}
    </article>
  );
}

function SlotMeter({ backups, keep }) {
  const complete = backups.filter((b) => b.complete).slice(0, keep);
  const slots = Array.from({ length: keep }, (_, i) => complete[i] || null);
  return (
    <div
      className={`grid gap-2 ${keep <= 2 ? 'grid-cols-2' : keep <= 3 ? 'grid-cols-3' : 'grid-cols-4 sm:grid-cols-5'}`}
      role="img"
      aria-label={`${complete.length} of ${keep} backup slots used`}
    >
      {slots.map((slot, i) => (
        <div
          key={slot?.name || `empty-${i}`}
          className={`rounded-xl px-3 py-2.5 text-center border ${
            slot
              ? i === 0
                ? 'border-emerald-200 bg-emerald-50'
                : 'border-gray-200 bg-white'
              : 'border-dashed border-gray-300 bg-gray-50/60'
          }`}
        >
          <p className={`text-[10px] font-bold uppercase tracking-wide ${slot ? 'text-gray-500' : 'text-gray-400'}`}>
            {i === 0 ? 'Latest' : `Slot ${i + 1}`}
          </p>
          <p className={`mt-0.5 text-sm font-semibold tabular-nums ${slot ? 'text-gray-900' : 'text-gray-400'}`}>
            {slot ? dayParts(slot.date).long : 'Empty'}
          </p>
        </div>
      ))}
    </div>
  );
}

export default function BackupList({
  backups,
  keep,
  retainDays,
  timeZone,
  now,
  busyName,
  loading,
  onVerify,
  onDelete,
  onRun,
  runDisabled,
}) {
  const firstCompleteName = backups.find((b) => b.complete)?.name;

  return (
    <section aria-labelledby="restore-points-heading" className="space-y-4">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="restore-points-heading" className="text-base font-semibold text-gray-900">
            Restore points
          </h2>
          <p className="text-sm text-gray-500">
            The {keep} newest backups are kept, none older than {retainDays} days.
          </p>
        </div>
      </div>

      <SlotMeter backups={backups} keep={keep} />

      {loading && backups.length === 0 ? (
        <div className="space-y-3" aria-hidden>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[116px] animate-pulse rounded-2xl border border-gray-200 bg-white" />
          ))}
        </div>
      ) : backups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100 text-gray-400">
            <DatabaseBackup size={26} aria-hidden />
          </div>
          <h3 className="text-base font-semibold text-gray-900">No backups yet</h3>
          <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500">
            Your first backup copies every collection to the backup cluster. It usually takes a few
            minutes.
          </p>
          <button
            type="button"
            onClick={onRun}
            disabled={runDisabled}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <DatabaseBackup size={16} aria-hidden />
            Create first backup
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {backups.map((backup) => (
            <BackupCard
              key={backup.name}
              backup={backup}
              isLatest={backup.name === firstCompleteName}
              now={now}
              timeZone={timeZone}
              retainDays={retainDays}
              keep={keep}
              busyName={busyName}
              onVerify={onVerify}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </section>
  );
}
