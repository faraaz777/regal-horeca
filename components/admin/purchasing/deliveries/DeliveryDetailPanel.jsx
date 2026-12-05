'use client';

import { useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import toast from 'react-hot-toast';
import { Archive, ArrowRight, Calendar, Check } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import { liveRecord } from '@/lib/hooks/useSWRConfig';
import { timeAgo } from '@/components/admin/purchasing/format';
import {
  daysBetween,
  dueMark,
  initials,
  sectionOfDays,
  shortDay,
} from '@/components/admin/purchasing/deliveries/deliveryFormat';
import { RECEIVABLE_ORDER_STATUSES } from '@/lib/shared/purchasingConstants';

const fetcher = (url) => adminJson(url);
/** Keep the panel short so the left queue does not need a bottom scrollbar. */
const TIMELINE_SHOWN = 3;

/**
 * Selected delivery: still expected lines, timeline, supplier, and the next
 * actions. Reschedule needs purchasing:deliveries:manage; Receive needs
 * purchasing:receipts:write. The server enforces both either way.
 */
export default function DeliveryDetailPanel({ orderId, today, canReceive, canReschedule, onClose, onChanged }) {
  const { data, mutate } = useSWR(`/api/admin/purchasing/orders/${orderId}`, fetcher, liveRecord);
  const { data: timelineData, mutate: mutateTimeline } = useSWR(
    `/api/admin/purchasing/orders/${orderId}/timeline`,
    fetcher
  );
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const order = data?.data;
  if (!order) {
    return (
      <aside className="dl-order-panel">
        <div className="dl-order-top">
          <p className="dl-eyebrow">Selected delivery</p>
          <button type="button" onClick={onClose} aria-label="Close order details">
            ×
          </button>
        </div>
        <p className="dl-loading" style={{ padding: '22px' }}>
          Loading…
        </p>
      </aside>
    );
  }

  const openLines = order.lines.filter((line) => line.expectedQty > 0);
  const promised = openLines.map((line) => line.deliveryDate).filter(Boolean).sort()[0] || '';
  const days = promised ? daysBetween(today, promised) : null;
  const section = sectionOfDays(days);
  const receivable = RECEIVABLE_ORDER_STATUSES.includes(order.status) && openLines.length > 0;
  const entries = timelineData?.data || [];

  async function moveDate(line) {
    if (!editing?.date) return;
    setBusy(true);
    try {
      await adminJson(`/api/admin/purchasing/orders/${order.id}/lines/${line.id}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ deliveryDate: editing.date, reason: editing.reason }),
      });
      toast.success('Delivery date moved');
      refreshAdminData();
      setEditing(null);
      await Promise.all([mutate(), mutateTimeline()]);
      onChanged();
    } catch (error) {
      toast.error(error?.message || 'Could not move the date');
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="dl-order-panel">
      <div className="dl-order-top">
        <div>
          <p className="dl-eyebrow">Selected delivery</p>
          <h2>{order.poNumber}</h2>
          <p>{order.partyName}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close order details">
          ×
        </button>
      </div>

      {promised ? (
        <div className="dl-order-summary">
          <div className="dl-date-tile">
            <Calendar size={16} />
            <span>
              <small>Next delivery</small>
              <strong>{shortDay(promised)}</strong>
            </span>
          </div>
          <mark className={section}>{dueMark(days)}</mark>
        </div>
      ) : openLines.length ? (
        <div className="dl-order-summary">
          <p style={{ margin: 0, color: 'var(--dl-muted)', fontSize: 11 }}>No delivery date yet. Set one so this can be chased.</p>
          <mark className="undated">No date</mark>
        </div>
      ) : (
        <div className="dl-order-summary">
          <p style={{ margin: 0, color: 'var(--dl-muted)', fontSize: 11 }}>Nothing more is expected on this order.</p>
        </div>
      )}

      {openLines.length ? (
        <div>
          {openLines.map((line) => (
            <div key={line.id} className="dl-item-block">
              <div className="dl-item-row">
                <div className="dl-item-copy">
                  <p className="dl-eyebrow">Still expected</p>
                  <strong>{line.productTitle}</strong>
                  <span>
                    {line.expectedQty} {line.stockUnit}
                    {line.sku ? ` · ${line.sku}` : ''}
                    {line.originalDeliveryDate && line.originalDeliveryDate !== line.deliveryDate
                      ? ` · first promised ${shortDay(line.originalDeliveryDate, { weekday: false })}`
                      : ''}
                  </span>
                </div>
                {canReschedule ? (
                  <button
                    type="button"
                    className="dl-reschedule-btn"
                    onClick={() =>
                      setEditing(
                        editing?.lineId === line.id
                          ? null
                          : { lineId: line.id, date: line.deliveryDate, reason: '' }
                      )
                    }
                  >
                    {line.deliveryDate ? 'Reschedule' : 'Set date'}
                  </button>
                ) : null}
              </div>
              {editing?.lineId === line.id ? (
                <div className="dl-reschedule-form">
                  <label>
                    New date
                    <input
                      type="date"
                      value={editing.date}
                      onChange={(event) => setEditing({ ...editing, date: event.target.value })}
                    />
                  </label>
                  <label>
                    Note
                    <input
                      value={editing.reason}
                      onChange={(event) => setEditing({ ...editing, reason: event.target.value })}
                    />
                  </label>
                  <div className="dl-reschedule-actions">
                    <button type="button" className="primary" disabled={busy || !editing.date} onClick={() => moveDate(line)}>
                      Move date
                    </button>
                    <button type="button" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="dl-timeline">
        <p className="dl-eyebrow">Order timeline</p>
        {entries.length === 0 ? (
          <p style={{ color: 'var(--dl-muted)', fontSize: 11, margin: '0 0 12px' }}>No activity yet.</p>
        ) : (
          entries.slice(0, TIMELINE_SHOWN).map((entry, index) => (
            <div className="dl-event" key={entry.id}>
              <div className="dl-event-dot done">
                <Check size={10} strokeWidth={3} />
              </div>
              <div>
                <strong>{entry.label}</strong>
                <span>{timeAgo(entry.at)}</span>
                {entry.comment ? <small>{entry.comment}</small> : null}
                {entry.actorName ? <small>{entry.actorName}</small> : null}
              </div>
              {index < Math.min(entries.length, TIMELINE_SHOWN) - 1 ? <i /> : null}
            </div>
          ))
        )}
      </div>
      <Link href={`/admin/purchasing/orders/${order.id}`} className="dl-timeline-link">
        Full history
      </Link>

      <div className="dl-supplier-card">
        <div className="dl-supplier-icon">{initials(order.partyName)}</div>
        <div>
          <strong>{order.partyName}</strong>
          <span>{order.createdBy ? `Buyer · ${order.createdBy}` : 'Supplier'}</span>
        </div>
        {order.partyPhone ? <a href={`tel:${order.partyPhone}`}>{order.partyPhone}</a> : <small>—</small>}
      </div>

      <div className="dl-panel-actions">
        {canReceive && receivable ? (
          <Link href={`/admin/purchasing/orders/${order.id}/receive`} className="receive">
            <Archive size={16} /> Receive
          </Link>
        ) : (
          <button type="button" disabled style={{ opacity: 0.35, cursor: 'default' }}>
            <Archive size={16} /> Receive
          </button>
        )}
        <Link href={`/admin/purchasing/orders/${order.id}`}>
          Open order <ArrowRight size={15} />
        </Link>
      </div>
    </aside>
  );
}
