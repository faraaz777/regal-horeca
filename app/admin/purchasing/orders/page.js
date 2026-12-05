'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { liveList } from '@/lib/hooks/useSWRConfig';
import { Plus, Search } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { formatDay } from '@/components/admin/purchasing/format';
import { formatPaise } from '@/lib/shared/formatMoney';
import {
  PURCHASE_ORDER_STATUS,
  PURCHASE_ORDER_STATUS_LABELS,
} from '@/lib/shared/purchasingConstants';

const fetcher = (url) => adminJson(url);

const FILTERS = [
  { value: '', label: 'All' },
  { value: PURCHASE_ORDER_STATUS.DRAFT, label: 'Drafts' },
  { value: PURCHASE_ORDER_STATUS.SUBMITTED, label: 'Awaiting approval' },
  { value: PURCHASE_ORDER_STATUS.APPROVED, label: 'Approved' },
  { value: PURCHASE_ORDER_STATUS.PLACED, label: 'Placed' },
  { value: 'open', label: 'Open' },
  { value: PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED, label: 'Partly received' },
  { value: 'overdue', label: 'Overdue' },
  { value: PURCHASE_ORDER_STATUS.CLOSED, label: 'Closed' },
  { value: PURCHASE_ORDER_STATUS.CANCELLED, label: 'Cancelled' },
];

const STATUS_STYLES = {
  draft: 'bg-gray-100 text-gray-700',
  submitted: 'bg-amber-100 text-amber-900',
  approved: 'bg-green-100 text-green-900',
  placed: 'bg-emerald-100 text-emerald-900',
  partially_received: 'bg-blue-100 text-blue-900',
  closed: 'bg-gray-100 text-gray-800',
  cancelled: 'bg-red-50 text-red-700',
};

export function OrderStatusBadge({ status, urgent = false }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[status] || 'bg-gray-100'}`}>
        {PURCHASE_ORDER_STATUS_LABELS[status] || status}
      </span>
      {urgent ? (
        <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-medium text-white">Urgent</span>
      ) : null}
    </span>
  );
}

function Progress({ accepted, ordered }) {
  const pct = ordered > 0 ? Math.min(100, Math.round((accepted / ordered) * 100)) : 0;
  return (
    <div className="min-w-[6rem]">
      <div className="h-1.5 overflow-hidden rounded-full bg-gray-100">
        <div className="h-1.5 rounded-full bg-gray-900" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] tabular-nums text-gray-500">
        {accepted} / {ordered}
      </p>
    </div>
  );
}

/**
 * Purchase order list.
 *
 * All, and Overdue, list every order. The other tabs list the signed-in
 * buyer's own orders. Super Admin sees every order in every tab.
 * Counts ignore the search box, so the pills stay a map of the work.
 */
export default function PurchaseOrdersRoute() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">Loading…</p>}>
      <PurchaseOrdersPage />
    </Suspense>
  );
}

function PurchaseOrdersPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = searchParams.get('status') || '';
  const { canReadOrders, canWriteOrders, canApproveOrders, loaded } = usePurchasingAccess();
  const [status, setStatus] = useState(
    requested === 'open' || requested === 'overdue' || Object.values(PURCHASE_ORDER_STATUS).includes(requested)
      ? requested
      : ''
  );
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const listUrl = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), limit: '25' });
    if (status) params.set('status', status);
    if (q) params.set('q', q);
    return `/api/admin/purchasing/orders?${params}`;
  }, [status, q, page]);

  const { data, error, isLoading } = useSWR(canReadOrders ? listUrl : null, fetcher, liveList);

  const rows = data?.data || [];
  const meta = data?.meta || { page: 1, pages: 1, total: 0, counts: {} };

  if (loaded && !canReadOrders) {
    return <p className="text-sm text-gray-600">You do not have access to purchase orders.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Orders</h1>
          <p className="mt-1 text-sm text-gray-500">
            {canApproveOrders
              ? 'Every order is listed here. Approve, reject, and change quantities from Notifications.'
              : 'All shows every order. The other tabs show orders you created. Approved is not placed until the supplier is told.'}
          </p>
        </div>
        {canWriteOrders ? (
          <Link
            href="/admin/purchasing/orders/new"
            className="inline-flex items-center gap-2 rounded-md bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            <Plus size={16} /> New order
          </Link>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1" role="tablist" aria-label="Order status">
          {FILTERS.map((item) => {
            const counts = meta.counts || {};
            const count = !item.value
              ? counts.all || 0
              : item.value === 'open'
                ? (counts.placed || 0) + (counts.partially_received || 0)
                : item.value === 'overdue'
                  ? counts.overdue || 0
                  : counts[item.value] || 0;
            return (
              <button
                key={item.value || 'all'}
                type="button"
                role="tab"
                aria-selected={status === item.value}
                onClick={() => {
                  setStatus(item.value);
                  setPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  status === item.value ? 'bg-black text-white' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {item.label}
                <span className="ml-1.5 tabular-nums opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="relative ml-auto w-full max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="PO number, party or SKU"
            className="w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-black/10"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50 text-left text-[11px] uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Order</th>
              <th className="px-4 py-2.5 font-semibold">Party</th>
              <th className="px-4 py-2.5 font-semibold">By</th>
              <th className="px-4 py-2.5 font-semibold">Date</th>
              <th className="px-4 py-2.5 text-right font-semibold">Total</th>
              <th className="px-4 py-2.5 font-semibold">Received</th>
              <th className="px-4 py-2.5 font-semibold">Next delivery</th>
              <th className="px-4 py-2.5 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm">
            {error ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-red-600">{error.message || 'Could not load orders.'}</td></tr>
            ) : null}
            {!error && isLoading && rows.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-500">Loading…</td></tr>
            ) : null}
            {!error && !isLoading && rows.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-500">{q ? 'No order matches that search.' : 'No orders yet.'}</td></tr>
            ) : null}
            {rows.map((row) => (
              <tr
                key={row.id}
                onClick={() => router.push(`/admin/purchasing/orders/${row.id}`)}
                className="cursor-pointer hover:bg-gray-50"
              >
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-gray-700">{row.poNumber}</td>
                <td className="px-4 py-3 font-medium text-gray-900">{row.partyName}</td>
                <td className="whitespace-nowrap px-4 py-3 text-gray-600">{row.createdBy || '—'}</td>
                <td className="whitespace-nowrap px-4 py-3 text-gray-600">{formatDay(row.createdAt)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-gray-800">
                  {row.totalPaise == null ? '—' : formatPaise(row.totalPaise)}
                </td>
                <td className="px-4 py-3">
                  <Progress accepted={row.netReceivedStockQty} ordered={row.orderedStockQty} />
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-gray-600">{formatDay(row.nextDeliveryDate)}</td>
                <td className="whitespace-nowrap px-4 py-3">
                  <OrderStatusBadge status={row.status} urgent={row.isUrgent && row.status === 'submitted'} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {meta.total > (meta.limit || 25) ? (
          <div className="flex items-center justify-between border-t border-gray-200 px-4 py-2.5 text-xs text-gray-600">
            <span className="tabular-nums">Page {meta.page} of {meta.pages}</span>
            <div className="flex gap-2">
              <button type="button" disabled={meta.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded-md border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-40">Previous</button>
              <button type="button" disabled={meta.page >= meta.pages} onClick={() => setPage((p) => p + 1)} className="rounded-md border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-40">Next</button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
