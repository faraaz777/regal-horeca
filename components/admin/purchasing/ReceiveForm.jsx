'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { Minus, Package, Plus } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { refreshAdminData } from '@/lib/client/refreshAdminData';

/**
 * Compact ± qty control. Caps at `max` so Good and Damaged share the
 * still-due pool the same way opening-stock allocation shares remaining.
 */
function PoolStepper({ id, label, value, max, onChange, accent = 'gray' }) {
  const canDown = value > 0;
  const canUp = value < max;
  const border =
    accent === 'amber'
      ? 'border-amber-200 bg-amber-50/40'
      : accent === 'emerald'
        ? 'border-emerald-200 bg-emerald-50/40'
        : 'border-gray-200 bg-white';

  return (
    <div className="min-w-0 flex-1">
      <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-gray-500" htmlFor={id}>
        {label}
      </label>
      <div className={`flex items-stretch overflow-hidden rounded-xl border ${border}`}>
        <button
          type="button"
          disabled={!canDown}
          onClick={() => onChange(value - 1)}
          aria-label={`Decrease ${label}`}
          className="flex h-11 w-10 shrink-0 items-center justify-center border-r border-gray-200/80 text-gray-700 hover:bg-white/70 disabled:opacity-30"
        >
          <Minus size={16} />
        </button>
        <input
          id={id}
          inputMode="numeric"
          className="min-w-0 flex-1 bg-transparent px-1 text-center text-base font-semibold tabular-nums text-gray-900 outline-none"
          value={String(value)}
          onChange={(event) => {
            const raw = event.target.value.replace(/\D/g, '');
            if (raw === '') {
              onChange(0);
              return;
            }
            onChange(Math.min(max, Number(raw)));
          }}
        />
        <button
          type="button"
          disabled={!canUp}
          onClick={() => onChange(value + 1)}
          aria-label={`Increase ${label}`}
          className="flex h-11 w-10 shrink-0 items-center justify-center border-l border-gray-200/80 text-gray-700 hover:bg-white/70 disabled:opacity-30"
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  );
}

/**
 * Receive against one placed order.
 *
 * Good + Damaged share the still-due pool for this delivery (like opening
 * stock remaining). Both start at 0 so staff count what arrived; + locks
 * when the pool is empty. Rejected units are recorded but do not close
 * still-due on the order — replacements stay open until short-closed.
 * The request id lasts for the life of this form so a double click posts once.
 */
export default function ReceiveForm({ order }) {
  const router = useRouter();
  const [requestId, setRequestId] = useState('');
  useEffect(() => {
    setRequestId(crypto.randomUUID());
  }, []);

  const openLines = order.lines.filter((line) => Number(line.expectedQty) > 0);

  /**
   * UI says "items"; `order.lines` are the PO line items. Do not rename API
   * fields to "items". Good and Damaged start at 0 — staff count what
   * arrived; both are capped by the shared still-due pool.
   */
  const [rows, setRows] = useState(() =>
    Object.fromEntries(
      openLines.map((line) => [line.id, { accepted: 0, rejected: 0, reason: '' }])
    )
  );
  const [notes, setNotes] = useState('');
  const [posting, setPosting] = useState(false);

  const summary = useMemo(() => {
    let acceptedTotal = 0;
    let rejectedTotal = 0;
    let linesTouched = 0;
    let leftTotal = 0;
    for (const line of openLines) {
      const row = rows[line.id];
      if (!row) continue;
      const due = Number(line.expectedQty) || 0;
      const accepted = Number(row.accepted) || 0;
      const rejected = Number(row.rejected) || 0;
      leftTotal += Math.max(0, due - accepted - rejected);
      if (accepted === 0 && rejected === 0) continue;
      linesTouched += 1;
      acceptedTotal += accepted;
      rejectedTotal += rejected;
    }
    return { acceptedTotal, rejectedTotal, linesTouched, leftTotal };
  }, [openLines, rows]);

  const problem = useMemo(() => {
    let any = false;
    for (const line of openLines) {
      const row = rows[line.id];
      if (!row) continue;
      const due = Number(line.expectedQty) || 0;
      const accepted = Number(row.accepted) || 0;
      const rejected = Number(row.rejected) || 0;
      if (accepted === 0 && rejected === 0) continue;
      any = true;
      if (accepted + rejected > due) {
        return `${line.productTitle}: only ${due} ${line.stockUnit} are still due.`;
      }
      if (rejected > 0 && !row.reason.trim()) {
        return `${line.productTitle}: say why it was damaged.`;
      }
    }
    if (!any) return 'Enter what arrived, or mark damaged.';
    return '';
  }, [openLines, rows]);

  /**
   * Changing Good or Damaged always clamps against the shared pool so
   * remaining never goes negative and + locks when the pool is empty.
   */
  function setPoolQty(lineId, field, next) {
    setRows((prev) => {
      const row = prev[lineId];
      const line = openLines.find((entry) => entry.id === lineId);
      if (!row || !line) return prev;
      const due = Number(line.expectedQty) || 0;
      const other = field === 'accepted' ? Number(row.rejected) || 0 : Number(row.accepted) || 0;
      const capped = Math.max(0, Math.min(due - other, Math.round(Number(next) || 0)));
      const nextRow = { ...row, [field]: capped };
      if (field === 'rejected' && capped === 0) nextRow.reason = '';
      return { ...prev, [lineId]: nextRow };
    });
  }

  function patchReason(lineId, reason) {
    setRows((prev) => ({ ...prev, [lineId]: { ...prev[lineId], reason } }));
  }

  async function post() {
    if (!requestId || problem) {
      if (problem) toast.error(problem);
      return;
    }
    const lines = openLines
      .map((line) => {
        const row = rows[line.id];
        const acceptedQty = Number(row.accepted) || 0;
        const rejectedQty = Number(row.rejected) || 0;
        if (!acceptedQty && !rejectedQty) return null;
        return {
          lineId: line.id,
          acceptedQty,
          rejectedQty,
          rejectReason: row.reason.trim(),
        };
      })
      .filter(Boolean);

    setPosting(true);
    try {
      const res = await adminJson(`/api/admin/purchasing/orders/${order.id}/receipts`, {
        method: 'POST',
        body: JSON.stringify({
          clientRequestId: requestId,
          notes: notes.trim(),
          lines,
        }),
      });
      toast.success(res.meta?.replayed ? 'This receipt was already posted' : `Posted ${res.data.grnNumber}`);
      refreshAdminData();
      router.push(`/admin/purchasing/orders/${order.id}`);
    } catch (error) {
      toast.error(error.message || 'Could not post the receipt');
    } finally {
      setPosting(false);
    }
  }

  const ready = !problem && Boolean(requestId) && !posting;

  return (
    <div className="space-y-3 pb-28">
      <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2">
        <label className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-gray-400" htmlFor="receipt-notes">
          Note
        </label>
        <input
          id="receipt-notes"
          className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 outline-none placeholder:text-gray-400"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Optional — this receipt only"
        />
      </div>

      <div className="space-y-2">
        {openLines.map((line) => {
          const row = rows[line.id];
          const due = Number(line.expectedQty) || 0;
          const accepted = Number(row.accepted) || 0;
          const rejected = Number(row.rejected) || 0;
          const remaining = Math.max(0, due - accepted - rejected);
          const goodMax = due - rejected;
          const damagedMax = due - accepted;

          return (
            <section
              key={line.id}
              className={`rounded-xl border bg-white p-3 ${
                remaining === 0 && (accepted > 0 || rejected > 0)
                  ? 'border-emerald-200'
                  : 'border-gray-200'
              }`}
            >
              <div className="flex gap-3">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50 sm:h-14 sm:w-14">
                  {line.image ? (
                    <img
                      src={line.image}
                      alt=""
                      width={56}
                      height={56}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-gray-300">
                      <Package size={22} />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold leading-snug text-gray-900">{line.productTitle}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-gray-500">
                    {line.sku ? `SKU ${line.sku}` : 'No SKU'}
                    {line.barcode ? ` · ${line.barcode}` : ''}
                  </p>
                  <p className="mt-1 text-xs tabular-nums text-gray-600">
                    Due <span className="font-semibold text-gray-900">{due}</span> {line.stockUnit}
                    <span className="text-gray-300"> · </span>
                    Left{' '}
                    <span className={`font-semibold ${remaining === 0 ? 'text-emerald-700' : 'text-gray-900'}`}>
                      {remaining}
                    </span>
                  </p>
                </div>
              </div>

              <div className="mt-3 flex gap-2">
                <PoolStepper
                  id={`good-${line.id}`}
                  label="Good"
                  value={accepted}
                  max={goodMax}
                  accent="emerald"
                  onChange={(next) => setPoolQty(line.id, 'accepted', next)}
                />
                <PoolStepper
                  id={`dmg-${line.id}`}
                  label="Damaged"
                  value={rejected}
                  max={damagedMax}
                  accent="amber"
                  onChange={(next) => setPoolQty(line.id, 'rejected', next)}
                />
              </div>

              {rejected > 0 ? (
                <input
                  id={`why-${line.id}`}
                  className="mt-2 h-10 w-full rounded-lg border border-amber-300 bg-amber-50/40 px-3 text-sm text-gray-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                  value={row.reason}
                  onChange={(event) => patchReason(line.id, event.target.value)}
                  placeholder="Why damaged — required"
                />
              ) : null}
            </section>
          );
        })}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur supports-[padding:max(0px)]:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:static sm:rounded-xl sm:border sm:border-gray-200 sm:bg-white sm:p-3 sm:backdrop-blur-none">
        <div className="mx-auto flex max-w-3xl flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            {problem ? (
              <p className="text-sm text-amber-800">{problem}</p>
            ) : (
              <p className="text-sm text-gray-600">
                <span className="font-semibold tabular-nums text-gray-900">{summary.acceptedTotal}</span> good
                {summary.rejectedTotal ? (
                  <>
                    {' · '}
                    <span className="font-semibold tabular-nums text-gray-900">{summary.rejectedTotal}</span> damaged
                  </>
                ) : null}
                {summary.leftTotal > 0 ? (
                  <>
                    {' · '}
                    <span className="tabular-nums text-gray-500">{summary.leftTotal} left for later</span>
                  </>
                ) : null}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={!ready}
            onClick={post}
            className="flex h-11 w-full shrink-0 items-center justify-center rounded-xl bg-black px-6 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-40 sm:w-auto sm:min-w-[140px]"
          >
            {posting ? 'Posting…' : 'Post receipt'}
          </button>
        </div>
      </div>
    </div>
  );
}
