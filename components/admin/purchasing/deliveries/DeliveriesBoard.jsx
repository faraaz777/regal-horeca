'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { liveList } from '@/lib/hooks/useSWRConfig';
import { Archive, ArrowRight, Calendar, Clock, PackageOpen, Search, Truck, X } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import DeliveryCadence from '@/components/admin/purchasing/deliveries/DeliveryCadence';
import DeliveryDetailPanel from '@/components/admin/purchasing/deliveries/DeliveryDetailPanel';
import DeliveryTable from '@/components/admin/purchasing/deliveries/DeliveryTable';
import { longDay, padCount, shortDay } from '@/components/admin/purchasing/deliveries/deliveryFormat';
import '@/components/admin/purchasing/deliveries/deliveries.css';

const fetcher = (url) => adminJson(url);
const SEARCH_DELAY_MS = 350;
const PAGE_PATH = '/admin/purchasing/deliveries';

/**
 * Deliveries operations board.
 *
 * Visual language matches the dark orange-and-black prototype. Behaviour stays
 * wired to the live deliveries API: filters live in the URL, rows are one per
 * order, and the fourth metric is goods waiting for a rack (not money).
 */
export default function DeliveriesBoard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { canReadOrders, canWriteReceipts, canManageDeliveries, canPutAway, loaded } = usePurchasingAccess();
  const panelRef = useRef(null);

  const from = searchParams.get('from') || '';
  const section = searchParams.get('section') || 'all';
  const day = searchParams.get('day') || '';
  const q = searchParams.get('q') || '';
  const partyId = searchParams.get('partyId') || '';
  const page = searchParams.get('page') || '1';
  const selectedId = searchParams.get('order') || '';

  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);

  const listParams = new URLSearchParams({ section, page });
  for (const [name, value] of Object.entries({ from, day, q, partyId })) {
    if (value) listParams.set(name, value);
  }
  const key = canReadOrders ? `/api/admin/purchasing/deliveries?${listParams.toString()}` : null;
  const { data, error, isLoading, isValidating, mutate } = useSWR(key, fetcher, liveList);
  const view = data?.data;
  const meta = data?.meta;

  function push(next, { keepPage = false } = {}) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [name, value] of Object.entries(next)) {
      if (!value) params.delete(name);
      else params.set(name, value);
    }
    if (!keepPage) params.delete('page');
    const query = params.toString();
    router.push(query ? `${PAGE_PATH}?${query}` : PAGE_PATH, { scroll: false });
  }

  useEffect(() => {
    if (search === q) return undefined;
    const timer = setTimeout(() => push({ q: search.trim() }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    if (selectedId && typeof window !== 'undefined' && window.innerWidth < 1080) {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [selectedId]);

  function shiftWeeks(weeks) {
    const base = Date.parse(`${view.from}T00:00:00Z`) + weeks * 7 * 86400000;
    push({ from: new Date(base).toISOString().slice(0, 10) });
  }

  if (!loaded) {
    return (
      <div className="deliveries-ops">
        <p className="dl-loading">Loading…</p>
      </div>
    );
  }
  if (!canReadOrders) {
    return (
      <div className="deliveries-ops">
        <p className="dl-denied">You do not have access to deliveries.</p>
      </div>
    );
  }
  if (error && !view) {
    return (
      <div className="deliveries-ops">
        <p className="dl-error">{error.message || 'Could not load deliveries.'}</p>
      </div>
    );
  }
  if (!view) {
    return (
      <div className="deliveries-ops">
        <Skeleton />
      </div>
    );
  }

  const filtered = Boolean(q || partyId);
  const waiting = view.waitingForRack || 0;
  return (
    <div className="deliveries-ops">
      <div className="dl-page">
        <section className="dl-page-heading">
          <div>
            <p className="dl-eyebrow">Warehouse operations / live</p>
            <h1 className="dl-title">Deliveries</h1>
            <p className="dl-subtitle">
              {longDay(view.today)}
              <span>·</span>
              What is still coming from suppliers
            </p>
          </div>
          {canPutAway ? (
            <div className="dl-heading-actions">
              <Link href="/admin/inventory/add" className="dl-primary-button">
                <Archive size={17} /> Put on racks <ArrowRight size={16} />
              </Link>
            </div>
          ) : null}
        </section>

        <section className="dl-metric-strip" aria-label="Delivery summary">
          <button
            type="button"
            className="dl-metric featured"
            onClick={() => push({ section: 'overdue', day: '', order: '' })}
          >
            <div className="dl-metric-icon">
              <Clock size={18} />
            </div>
            <div className="dl-metric-copy">
              <span>Overdue</span>
              <strong>{padCount(view.counts.overdueOrders)}</strong>
              <small>
                {view.counts.overdueLines
                  ? `${view.counts.overdueLines} ${view.counts.overdueLines === 1 ? 'item' : 'items'} late`
                  : 'Nothing late'}
              </small>
            </div>
          </button>

          <button type="button" className="dl-metric" onClick={() => push({ section: 'today', day: '' })}>
            <div className="dl-metric-icon">
              <Calendar size={18} />
            </div>
            <div className="dl-metric-copy">
              <span>Due today</span>
              <strong>{padCount(view.counts.todayOrders)}</strong>
              <small>
                {view.counts.todayLines
                  ? `${view.counts.todayLines} ${view.counts.todayLines === 1 ? 'item' : 'items'}`
                  : 'No items'}
              </small>
            </div>
          </button>

          <button type="button" className="dl-metric" onClick={() => push({ section: 'upcoming', day: '' })}>
            <div className="dl-metric-icon">
              <Truck size={18} />
            </div>
            <div className="dl-metric-copy">
              <span>Next 7 days</span>
              <strong>{padCount(view.counts.weekOrders)}</strong>
              <small>Orders arriving</small>
            </div>
          </button>

          {canPutAway ? (
            <Link href="/admin/inventory/add" className="dl-metric waiting">
              <div className="dl-metric-copy">
                <span>Waiting for a rack</span>
                <strong>{padCount(waiting)}</strong>
                <small>{waiting ? 'Received, not on racks yet' : 'Nothing waiting'}</small>
              </div>
              {waiting ? <div className="dl-waiting-hint">PUT AWAY →</div> : null}
            </Link>
          ) : (
            <div className="dl-metric waiting">
              <div className="dl-metric-copy">
                <span>Waiting for a rack</span>
                <strong>{padCount(waiting)}</strong>
                <small>{waiting ? 'Received, not on racks yet' : 'Nothing waiting'}</small>
              </div>
              <div className="dl-metric-icon">
                <PackageOpen size={18} />
              </div>
            </div>
          )}
        </section>

        <section className="dl-toolbar">
          <label className="dl-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search order, supplier, item or SKU"
              aria-label="Search deliveries"
            />
            {search ? (
              <button type="button" className="dl-search-clear" onClick={() => setSearch('')} aria-label="Clear search">
                <X size={14} />
              </button>
            ) : null}
          </label>
          <select
            className="dl-supplier-filter"
            value={partyId}
            onChange={(event) => push({ partyId: event.target.value })}
            aria-label="Filter by supplier"
          >
            <option value="">All suppliers</option>
            {view.suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name} ({supplier.orders})
              </option>
            ))}
          </select>
          {filtered ? (
            <button
              type="button"
              className="dl-clear-filters"
              onClick={() => {
                setSearch('');
                push({ q: '', partyId: '' });
              }}
            >
              Clear filters
            </button>
          ) : null}
        </section>

        <div className={`dl-workspace${selectedId ? '' : ' panel-closed'}`}>
          <div className="dl-main-column">
            <DeliveryCadence
              days={view.days}
              from={view.from}
              today={view.today}
              selectedDay={day}
              onPick={(date) => push({ day: date, section: '' })}
              onShift={shiftWeeks}
              onReset={() => push({ from: '' })}
            />
            <DeliveryTable
              rows={view.rows}
              tabs={view.tabs}
              section={view.section || section}
              dayLabel={day ? shortDay(day) : ''}
              selectedId={selectedId}
              meta={meta}
              loading={isValidating && !isLoading}
              onTab={(id) => push({ section: id, day: '' })}
              onSelect={(id) => push({ order: id }, { keepPage: true })}
              onPage={(next) => push({ page: String(next) }, { keepPage: true })}
              onClearDay={() => push({ day: '', section: 'all' })}
            />
          </div>

          <div ref={panelRef}>
            {selectedId ? (
              <DeliveryDetailPanel
                key={selectedId}
                orderId={selectedId}
                today={view.today}
                canReceive={canWriteReceipts}
                canReschedule={canManageDeliveries}
                onClose={() => push({ order: '' }, { keepPage: true })}
                onChanged={() => mutate()}
              />
            ) : (
              <div className="dl-panel-empty" style={{ display: 'none' }} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="dl-skeleton" aria-busy="true">
      <div style={{ height: 96 }} />
      <div style={{ height: 112 }} />
      <div style={{ height: 44 }} />
      <div style={{ height: 220 }} />
      <div style={{ height: 280 }} />
    </div>
  );
}
