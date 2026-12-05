'use client';

import { useRef, useState } from 'react';
import useSWR from 'swr';
import toast from 'react-hot-toast';
import { adminJson } from '@/lib/client/adminFetch';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import { inputClass, LABEL_CLASS } from '@/components/admin/purchasing/format';
import { RECEIVABLE_ORDER_STATUSES } from '@/lib/shared/purchasingConstants';

const fetcher = (url) => adminJson(url);

const OPEN = new Set(RECEIVABLE_ORDER_STATUSES);

function requestId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ret-${Date.now()}`;
}

/**
 * Per-line delivery actions on a placed order: move the date, close quantity
 * that will not arrive, or send accepted goods back. Short-close and a date
 * change never touch stock. A return takes stock off a rack only for goods
 * that were already put on one.
 *
 * Sending goods back needs purchasing:returns:write. Moving a date needs
 * purchasing:deliveries:manage. Without them the buttons are hidden; the
 * server refuses the request either way.
 */
export default function OrderLineActions({ order, canReturn = false, canReschedule = false, onChanged }) {
  const [panel, setPanel] = useState(null);
  const [busy, setBusy] = useState(false);
  const returnIds = useRef({});

  const returnableOf = (line) => (canReturn ? Number(line.acceptedQty) - Number(line.returnedQty) : 0);

  const lines = order.lines.filter((line) => {
    return (OPEN.has(order.status) && line.expectedQty > 0) || returnableOf(line) > 0;
  });
  if (!lines.length) return null;

  async function submit(url, body, done) {
    setBusy(true);
    try {
      await adminJson(url, { method: 'POST', body: JSON.stringify(body) });
      toast.success(done);
      refreshAdminData();
      setPanel(null);
      onChanged();
      return true;
    } catch (error) {
      toast.error(error.message || 'Could not update the line');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-400">Deliveries</h2>
      <ul className="divide-y divide-gray-100">
        {lines.map((line) => {
          const returnable = returnableOf(line);
          const open = OPEN.has(order.status) && line.expectedQty > 0;
          const active = panel?.lineId === line.id ? panel.kind : null;
          return (
            <li key={line.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-gray-900">{line.productTitle}</p>
                  <p className="text-xs text-gray-500 tabular-nums">
                    Still expected {line.expectedQty} {line.stockUnit}
                    {line.deliveryDate ? ` · ${line.deliveryDate}` : ''}
                    {returnable > 0 ? ` · Can return ${returnable}` : ''}
                    {line.waitingQty > 0 ? ` · ${line.waitingQty} waiting for a rack` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {open && canReschedule ? (
                    <button type="button" onClick={() => setPanel({ kind: 'date', lineId: line.id, date: line.deliveryDate || '', reason: '' })} className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50">
                      Reschedule
                    </button>
                  ) : null}
                  {open ? (
                    <button type="button" onClick={() => setPanel({ kind: 'close', lineId: line.id, qty: String(line.expectedQty), reason: '' })} className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50">
                      Short-close
                    </button>
                  ) : null}
                  {returnable > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPanel({
                          kind: 'return',
                          lineId: line.id,
                          qty: '',
                          reason: '',
                          locationId: '',
                          replacement: true,
                          source: line.waitingQty > 0 ? 'receiving' : 'rack',
                        })
                      }
                      className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                    >
                      Return
                    </button>
                  ) : null}
                </div>
              </div>
              {active === 'date' ? (
                <DateForm
                  panel={panel}
                  setPanel={setPanel}
                  busy={busy}
                  onSubmit={() =>
                    submit(
                      `/api/admin/purchasing/orders/${order.id}/lines/${line.id}/reschedule`,
                      { deliveryDate: panel.date, reason: panel.reason },
                      'Delivery date moved'
                    )
                  }
                />
              ) : null}
              {active === 'close' ? (
                <CloseForm
                  panel={panel}
                  setPanel={setPanel}
                  busy={busy}
                  unit={line.stockUnit}
                  onSubmit={() =>
                    submit(
                      `/api/admin/purchasing/orders/${order.id}/lines/${line.id}/short-close`,
                      { qty: Number(panel.qty), reason: panel.reason },
                      'Quantity closed'
                    )
                  }
                />
              ) : null}
              {active === 'return' ? (
                <ReturnForm
                  panel={panel}
                  setPanel={setPanel}
                  busy={busy}
                  productId={line.productId}
                  unit={line.stockUnit}
                  waiting={Number(line.waitingQty) || 0}
                  onRacks={Number(line.onRacksQty) || 0}
                  onSubmit={async () => {
                    if (!returnIds.current[line.id]) returnIds.current[line.id] = requestId();
                    const fromReceiving = panel.source === 'receiving';
                    const ok = await submit(
                      `/api/admin/purchasing/orders/${order.id}/returns`,
                      {
                        clientRequestId: returnIds.current[line.id],
                        lineId: line.id,
                        qty: Number(panel.qty),
                        fromReceiving,
                        ...(fromReceiving ? {} : { locationId: panel.locationId }),
                        reason: panel.reason,
                        replacementExpected: panel.replacement,
                      },
                      panel.replacement ? 'Return posted. A replacement is still expected.' : 'Return posted'
                    );
                    if (ok) returnIds.current[line.id] = null;
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DateForm({ panel, setPanel, busy, onSubmit }) {
  return (
    <div className="mt-3 grid max-w-lg gap-2 sm:grid-cols-2">
      <div>
        <label className={LABEL_CLASS}>New date</label>
        <input type="date" className={inputClass()} value={panel.date} onChange={(event) => setPanel({ ...panel, date: event.target.value })} />
      </div>
      <div>
        <label className={LABEL_CLASS}>Note</label>
        <input className={inputClass()} value={panel.reason} onChange={(event) => setPanel({ ...panel, reason: event.target.value })} />
      </div>
      <FormButtons busy={busy} label="Move date" onSubmit={onSubmit} onClose={() => setPanel(null)} />
    </div>
  );
}

function CloseForm({ panel, setPanel, busy, unit, onSubmit }) {
  return (
    <div className="mt-3 grid max-w-lg gap-2 sm:grid-cols-2">
      <div>
        <label className={LABEL_CLASS}>Quantity not coming ({unit})</label>
        <input inputMode="numeric" className={inputClass()} value={panel.qty} onChange={(event) => setPanel({ ...panel, qty: event.target.value })} />
      </div>
      <div>
        <label className={LABEL_CLASS}>Why</label>
        <input className={inputClass()} value={panel.reason} onChange={(event) => setPanel({ ...panel, reason: event.target.value })} />
      </div>
      <FormButtons busy={busy} label="Short-close" onSubmit={onSubmit} onClose={() => setPanel(null)} />
    </div>
  );
}

/**
 * Goods go back from receiving (not yet on a rack, no stock moves) or from a
 * rack. The choice is shown only when both hold some, and the limit follows
 * the choice so the form never offers a quantity the server would refuse.
 */
function ReturnForm({ panel, setPanel, busy, productId, unit, waiting, onRacks, onSubmit }) {
  const fromReceiving = panel.source === 'receiving';
  const maxQty = fromReceiving ? waiting : onRacks;
  const { data } = useSWR(
    panel.kind === 'return' && !fromReceiving ? `/api/admin/purchasing/items/${productId}/racks` : null,
    fetcher
  );
  const racks = data?.data || [];
  return (
    <div className="mt-3 max-w-lg space-y-2">
      {waiting > 0 && onRacks > 0 ? (
        <div className="flex gap-4 text-sm text-gray-700">
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={fromReceiving} onChange={() => setPanel({ ...panel, source: 'receiving', qty: '' })} />
            Waiting in receiving ({waiting})
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={!fromReceiving} onChange={() => setPanel({ ...panel, source: 'rack', qty: '' })} />
            On a rack ({onRacks})
          </label>
        </div>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <label className={LABEL_CLASS}>Quantity ({unit})</label>
          <input inputMode="numeric" className={inputClass()} value={panel.qty} onChange={(event) => setPanel({ ...panel, qty: event.target.value })} placeholder={`Up to ${maxQty}`} />
        </div>
        {fromReceiving ? (
          <div>
            <label className={LABEL_CLASS}>Leaves from</label>
            <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">Receiving. No rack stock changes.</p>
          </div>
        ) : (
          <div>
            <label className={LABEL_CLASS}>Rack it leaves</label>
            <select className={inputClass()} value={panel.locationId} onChange={(event) => setPanel({ ...panel, locationId: event.target.value })}>
              <option value="">{racks.length ? 'Choose a rack' : 'No stock on a rack'}</option>
              {racks.map((rack) => (
                <option key={rack.locationId} value={rack.locationId}>
                  {rack.path} · {rack.qty}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div>
        <label className={LABEL_CLASS}>Why</label>
        <input className={inputClass()} value={panel.reason} onChange={(event) => setPanel({ ...panel, reason: event.target.value })} />
      </div>
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={panel.replacement} onChange={(event) => setPanel({ ...panel, replacement: event.target.checked })} />
        Replacement expected — the supplier still owes this quantity
      </label>
      <FormButtons busy={busy} label="Post return" onSubmit={onSubmit} onClose={() => setPanel(null)} />
    </div>
  );
}

function FormButtons({ busy, label, onSubmit, onClose }) {
  return (
    <div className="flex gap-2 sm:col-span-2">
      <button type="button" disabled={busy} onClick={onSubmit} className="rounded-md bg-black px-3 py-1.5 text-sm text-white disabled:opacity-50">
        {label}
      </button>
      <button type="button" onClick={onClose} className="text-sm text-gray-500">Close</button>
    </div>
  );
}
