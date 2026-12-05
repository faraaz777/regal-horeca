'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { adminJson } from '@/lib/client/adminFetch';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import { inputClass } from '@/components/admin/purchasing/format';

/**
 * Approve, hold, or reject. Hold and reject ask for a note because the
 * requester is told the reason. The server repeats the same rules.
 */
export default function DemandReview({ demand, onDone }) {
  const [action, setAction] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const allocated = Number(demand.allocatedQty) || 0;
  const canApprove = demand.status === 'open' || demand.status === 'on_hold';
  const canHold = allocated === 0 && (demand.status === 'open' || demand.status === 'approved');
  const canReject = allocated === 0 && ['open', 'approved', 'on_hold'].includes(demand.status);

  if (!canApprove && !canHold && !canReject) return null;

  async function submit(event) {
    event.preventDefault();
    event.stopPropagation();
    setSaving(true);
    try {
      await adminJson(`/api/admin/purchasing/demands/${demand.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ action, note: note.trim() }),
      });
      toast.success(action === 'approve' ? 'Request approved' : action === 'hold' ? 'Request put on hold' : 'Request rejected');
      refreshAdminData();
      setAction('');
      setNote('');
      onDone?.();
    } catch (error) {
      toast.error(error?.message || 'Could not review the request');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div onClick={(event) => event.stopPropagation()}>
      {action ? (
        <form onSubmit={submit} className="space-y-2">
          <textarea
            className={inputClass('min-h-[4rem]')}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={action === 'approve' ? 'Note (optional)' : 'Say why'}
            required={action !== 'approve'}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-black px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-40"
            >
              {saving ? 'Saving…' : 'Confirm'}
            </button>
            <button
              type="button"
              onClick={() => setAction('')}
              className="rounded-md border border-gray-300 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {canApprove ? (
            <button type="button" onClick={() => setAction('approve')} className="rounded-full bg-green-100 px-2.5 py-1 text-[11px] font-medium text-green-900 hover:bg-green-200">
              Approve
            </button>
          ) : null}
          {canHold ? (
            <button type="button" onClick={() => setAction('hold')} className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-200">
              Hold
            </button>
          ) : null}
          {canReject ? (
            <button type="button" onClick={() => setAction('reject')} className="rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-100">
              Reject
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
