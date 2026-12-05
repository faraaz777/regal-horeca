'use client';

import { ChevronRight } from 'lucide-react';
import { dueMark, padCount, shortDay } from '@/components/admin/purchasing/deliveries/deliveryFormat';

const TABS = [
  ['all', 'All'],
  ['overdue', 'Overdue'],
  ['today', 'Today'],
  ['upcoming', 'Upcoming'],
  ['partial', 'Partly received'],
];

/**
 * Order queue. One row per open order; tabs carry counts that follow the
 * current search and supplier filter.
 */
export default function DeliveryTable({
  rows,
  tabs,
  section,
  dayLabel,
  selectedId,
  meta,
  loading,
  onTab,
  onSelect,
  onPage,
  onClearDay,
}) {
  const first = meta ? (meta.page - 1) * meta.limit + 1 : 0;
  const last = meta ? Math.min(meta.total, meta.page * meta.limit) : 0;

  return (
    <section className="dl-deliveries-panel">
      <div className="dl-section-head dl-table-head">
        <div>
          <p className="dl-eyebrow">Order queue</p>
          <h2>Open deliveries</h2>
        </div>
        <div className="dl-filters">
          {TABS.map(([id, label]) => {
            const active = !dayLabel && section === id;
            return (
              <button key={id} type="button" className={active ? 'active' : ''} onClick={() => onTab(id)}>
                {label}
                {tabs?.[id] ? ` ${tabs[id]}` : ''}
              </button>
            );
          })}
          {dayLabel ? (
            <button type="button" className="dl-day-chip" onClick={onClearDay}>
              {dayLabel} ✕
            </button>
          ) : null}
        </div>
      </div>

      <div className={`dl-table-scroll${loading ? ' opacity-60' : ''}`} style={loading ? { opacity: 0.6 } : undefined}>
        <div className="dl-table-wrap">
          <div className="dl-table-row dl-table-labels">
            <span>Order</span>
            <span>Supplier</span>
            <span>Items</span>
            <span>Received</span>
            <span>Promised</span>
            <span>Status</span>
          </div>
          {rows.length === 0 ? (
            <div className="dl-empty-result">No deliveries match this view.</div>
          ) : (
            rows.map((row, index) => {
              const selected = selectedId === row.orderId;
              const percent = row.orderedQty ? Math.min(100, Math.round((row.receivedQty / row.orderedQty) * 100)) : 0;
              const late = row.section === 'overdue';
              const needsDate = row.section === 'undated';
              return (
                <button
                  key={row.orderId}
                  type="button"
                  className={`dl-table-row dl-order-row${selected ? ' selected' : ''}${late ? ' late' : ''}${needsDate ? ' needs-date' : ''}`}
                  onClick={() => onSelect(row.orderId)}
                  aria-pressed={selected}
                >
                  <span className="dl-cell-order">
                    <b>{row.poNumber}</b>
                    <small>
                      {index + first} of {meta?.total || rows.length}
                      {row.isUrgent ? ' · Urgent' : ''}
                    </small>
                  </span>
                  <span className="dl-cell-supplier">{row.partyName || '—'}</span>
                  <span className="dl-cell-items">
                    <b>{row.itemTitle}</b>
                    {row.lineCount > 1 ? <small>+{row.lineCount - 1} more</small> : null}
                  </span>
                  <span className="dl-cell-received dl-received">
                    <i>
                      <em style={{ width: `${percent}%` }} />
                    </i>
                    <b>
                      {row.receivedQty}/{row.orderedQty}
                    </b>
                  </span>
                  <span className="dl-cell-promised">
                    <b>{shortDay(row.promisedDate)}</b>
                    <small>
                      {needsDate ? 'Set a date' : row.moved > 0 ? `Moved ${row.moved}×` : 'Next delivery'}
                    </small>
                  </span>
                  <span className="dl-cell-status">
                    <mark className={row.section}>{dueMark(row.daysFromToday)}</mark>
                    <ChevronRight size={16} />
                  </span>
                </button>
              );
            })
          )}
        </div>
        {meta && meta.total > 0 ? (
          <footer className="dl-panel-footer">
            <span>
              Showing {first}–{last} of {meta.total} {meta.total === 1 ? 'delivery' : 'deliveries'}
            </span>
            <div>
              <button type="button" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Previous page">
                ←
              </button>
              <b>{padCount(meta.page)}</b>
              <button type="button" disabled={meta.page >= meta.pages} onClick={() => onPage(meta.page + 1)} aria-label="Next page">
                →
              </button>
            </div>
          </footer>
        ) : null}
      </div>
    </section>
  );
}
