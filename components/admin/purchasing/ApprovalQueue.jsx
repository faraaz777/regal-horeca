'use client';

import { useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { adminJson } from '@/lib/client/adminFetch';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import { formatPaise } from '@/lib/shared/formatMoney';
import { inputClass, LABEL_CLASS, timeAgo } from '@/components/admin/purchasing/format';

/**
 * Where Super Admin decides an order. The orders page stays a register:
 * quantity changes, approval, and send-back happen here.
 *
 * The rows come from the live task list (taskService) that the
 * Notifications page loads, so the page owns the data and this list only
 * shows it and reports back with `onDone` after a decision.
 */
export default function ApprovalQueue({ rows, onDone }) {
  return (
    <ul className="divide-y divide-gray-100">
      {rows.map((row) => (
        <li key={row.id}>
          <ApprovalCard row={row} onDone={onDone} />
        </li>
      ))}
    </ul>
  );
}

function ApprovalCard({ row, onDone }) {
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState(null);
  const [qty, setQty] = useState({});
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [mode, setMode] = useState('');

  async function expand() {
    setOpen(true);
    if (order) return;
    try {
      const res = await adminJson(`/api/admin/purchasing/orders/${row.id}`);
      const detail = res.data;
      setOrder(detail);
      const initial = {};
      for (const line of detail.lines || []) initial[line.id] = line.orderQty;
      setQty(initial);
    } catch (error) {
      toast.error(error?.message || 'Could not load the order');
    }
  }

  async function approve() {
    if (!order) return;
    setSending(true);
    try {
      await adminJson(`/api/admin/purchasing/orders/${row.id}/actions`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'approve',
          lines: order.lines.map((line) => ({
            id: line.id,
            orderQty: Math.max(1, Math.round(Number(qty[line.id]) || line.orderQty)),
          })),
        }),
      });
      toast.success(`${row.poNumber} approved`);
      refreshAdminData();
      onDone();
    } catch (error) {
      toast.error(error?.message || 'Could not approve');
    } finally {
      setSending(false);
    }
  }

  async function sendBack() {
    if (!comment.trim()) {
      toast.error('Say what needs to change');
      return;
    }
    setSending(true);
    try {
      await adminJson(`/api/admin/purchasing/orders/${row.id}/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'send_back', comment: comment.trim() }),
      });
      toast.success(`${row.poNumber} sent back`);
      refreshAdminData();
      onDone();
    } catch (error) {
      toast.error(error?.message || 'Could not send it back');
    } finally {
      setSending(false);
    }
  }

  return (
    <article>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-gray-900">
            <Link href={`/admin/purchasing/orders/${row.id}`} className="hover:underline">
              {row.poNumber}
            </Link>
            <span className="font-normal text-gray-600"> · {row.partyName || 'No supplier'}</span>
            {row.isUrgent ? <span className="ml-2 rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-medium text-white">Urgent</span> : null}
          </p>
          <p className="text-xs text-gray-500">
            {row.lineCount} {row.lineCount === 1 ? 'item' : 'items'}
            {row.totalPaise != null ? ` · ${formatPaise(row.totalPaise)}` : ''}
            {row.createdBy ? ` · ${row.createdBy}` : ''}
            {row.submittedAt ? ` · ${timeAgo(row.submittedAt)}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={open ? () => setOpen(false) : expand}
          className="rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800"
        >
          {open ? 'Close' : 'Review'}
        </button>
      </div>
      {open ? (
        <div className="space-y-3 border-t border-gray-100 px-4 py-3">
          {!order ? <p className="text-sm text-gray-500">Loading…</p> : null}
          {order ? (
            <ul className="divide-y divide-gray-100">
              {order.lines.map((line) => (
                <li key={line.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-gray-900">{line.productTitle}</p>
                    <p className="text-[11px] text-gray-500">Asked {line.submittedOrderQty} {line.orderUnit}</p>
                  </div>
                  <input
                    aria-label={`Quantity for ${line.productTitle}`}
                    type="number"
                    min={1}
                    className={`${inputClass()} w-24 text-right tabular-nums`}
                    value={qty[line.id] ?? line.orderQty}
                    onChange={(event) => setQty((prev) => ({ ...prev, [line.id]: event.target.value }))}
                  />
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={sending || !order} onClick={approve} className="rounded-md bg-black px-3 py-1.5 text-sm text-white disabled:opacity-50">
              Approve
            </button>
            <button type="button" onClick={() => setMode(mode === 'back' ? '' : 'back')} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700">
              Send back
            </button>
          </div>
          {mode === 'back' ? (
            <div className="space-y-2">
              <label className={LABEL_CLASS} htmlFor={`back-${row.id}`}>What needs to change</label>
              <textarea id={`back-${row.id}`} rows={2} className={inputClass()} value={comment} onChange={(event) => setComment(event.target.value)} />
              <button type="button" disabled={sending} onClick={sendBack} className="rounded-md bg-black px-3 py-1.5 text-sm text-white disabled:opacity-50">
                Send back to draft
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
