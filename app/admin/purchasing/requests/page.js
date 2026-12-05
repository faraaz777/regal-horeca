'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import { liveList } from '@/lib/hooks/useSWRConfig';
import toast from 'react-hot-toast';
import { Plus, Search } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import DemandReview from '@/components/admin/purchasing/DemandReview';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { formatDay, inputClass } from '@/components/admin/purchasing/format';
import { ROLE_LABELS } from '@/lib/shared/roles';
import { DEMAND_STATUS, DEMAND_STATUS_LABELS } from '@/lib/shared/purchasingConstants';

const fetcher = (url) => adminJson(url);

const FILTERS = [
  { value: '', label: 'All' },
  { value: DEMAND_STATUS.OPEN, label: 'Open' },
  { value: DEMAND_STATUS.APPROVED, label: 'Approved' },
  { value: DEMAND_STATUS.ON_HOLD, label: 'On hold' },
  { value: DEMAND_STATUS.PARTLY_ORDERED, label: 'Partly ordered' },
  { value: DEMAND_STATUS.ORDERED, label: 'Ordered' },
  { value: DEMAND_STATUS.RECEIVED, label: 'Received' },
  { value: DEMAND_STATUS.REJECTED, label: 'Rejected' },
];

const STATUS_STYLES = {
  open: 'bg-sky-100 text-sky-900',
  approved: 'bg-green-100 text-green-900',
  on_hold: 'bg-amber-100 text-amber-900',
  rejected: 'bg-red-50 text-red-700',
  partly_ordered: 'bg-blue-100 text-blue-900',
  ordered: 'bg-indigo-100 text-indigo-900',
  received: 'bg-gray-100 text-gray-800',
};

const GROUPS = [
  { value: 'none', label: 'No group' },
  { value: 'item', label: 'Item' },
  { value: 'brand', label: 'Brand' },
  { value: 'department', label: 'Department' },
];

function canCover(row) {
  return Boolean(row.productId) && row.remainingQty > 0 && ['open', 'approved', 'partly_ordered'].includes(row.status);
}

export function DemandStatusBadge({ status }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[status] || 'bg-gray-100'}`}>
      {DEMAND_STATUS_LABELS[status] || status}
    </span>
  );
}

function groupRows(rows, group) {
  if (group === 'none') return [{ key: 'all', label: '', rows }];
  const buckets = new Map();
  for (const row of rows) {
    const key =
      group === 'brand'
        ? row.brand || ''
        : group === 'department'
          ? row.departmentName || ''
          : row.productId || row.productTitle;
    const label =
      group === 'brand'
        ? row.brand || 'No brand'
        : group === 'department'
          ? row.departmentName || 'No department'
          : row.productTitle;
    const bucket = buckets.get(key) || { key, label, rows: [] };
    bucket.rows.push(row);
    buckets.set(key, bucket);
  }
  return [...buckets.values()];
}

/**
 * Purchase requests.
 *
 * The pills count the caller's whole book (or only their own rows, for
 * sales and inventory). Grouping is of this page, so a long list stays
 * paginated instead of loading every request to draw a group.
 */
export default function PurchaseRequestsRoute() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">Loading…</p>}>
      <PurchaseRequestsPage />
    </Suspense>
  );
}

function PurchaseRequestsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = searchParams.get('status') || '';
  const { canReadDemands, canReviewDemands, canCreateDemands, canWriteOrders, loaded } = usePurchasingAccess();
  const [status, setStatus] = useState(Object.values(DEMAND_STATUS).includes(requested) ? requested : '');
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [group, setGroup] = useState('none');
  const [picked, setPicked] = useState({});
  const [party, setParty] = useState(null);
  const [partyQuery, setPartyQuery] = useState('');
  const [partyTerm, setPartyTerm] = useState('');
  const [branchId, setBranchId] = useState('');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => setPartyTerm(partyQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [partyQuery]);

  const listUrl = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), limit: '50' });
    if (status) params.set('status', status);
    if (q) params.set('q', q);
    return `/api/admin/purchasing/demands?${params}`;
  }, [status, q, page]);

  const canList = canReadDemands || canCreateDemands;
  const { data, error, isLoading, mutate } = useSWR(canList ? listUrl : null, fetcher, liveList);
  const { data: partyData } = useSWR(
    canWriteOrders && partyTerm.length >= 1
      ? `/api/admin/parties?q=${encodeURIComponent(partyTerm)}&limit=8&status=active`
      : null,
    fetcher
  );
  const { data: locationData } = useSWR(canWriteOrders ? '/api/admin/inventory/locations' : null, fetcher);

  const rows = data?.data || [];
  const meta = data?.meta || { page: 1, pages: 1, total: 0, counts: {} };
  const groups = groupRows(rows, group);
  const branches = (locationData?.locations || []).filter((loc) => loc.level === 'branch');
  const selected = rows.filter((row) => picked[row.id]);
  const allCount = Object.values(meta.counts || {}).reduce((sum, count) => sum + count, 0);

  function toggle(row) {
    setPicked((current) => {
      const next = { ...current };
      if (next[row.id]) delete next[row.id];
      else next[row.id] = row.remainingQty;
      return next;
    });
  }

  async function startOrder() {
    if (!party) {
      toast.error('Choose the party to buy from');
      return;
    }
    setStarting(true);
    try {
      const order = await adminJson('/api/admin/purchasing/demands/start-order', {
        method: 'POST',
        body: JSON.stringify({
          partyId: party.id,
          branchId: branchId || null,
          lines: selected.map((row) => ({ demandId: row.id, qty: Number(picked[row.id]) })),
        }),
      });
      toast.success(`Draft ${order.data.poNumber} created`);
      refreshAdminData();
      router.push(`/admin/purchasing/orders/${order.data.id}`);
    } catch (err) {
      toast.error(err?.message || 'Could not start the order');
      setStarting(false);
    }
  }

  if (loaded && !canList) {
    return <p className="text-sm text-gray-600">You do not have access to purchase requests.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Requests</h1>
          <p className="mt-1 text-sm text-gray-500">
            {canReadDemands
              ? 'Choose how much of each request to put on an order. The rest stays open.'
              : 'Requests you have raised. Purchase reviews them and places the order.'}
          </p>
        </div>
        {canCreateDemands ? (
          <Link
            href="/admin/purchasing/requests/new"
            className="inline-flex items-center gap-2 rounded-md bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            <Plus size={16} />
            New request
          </Link>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => {
          const count = filter.value ? meta.counts?.[filter.value] || 0 : allCount;
          const active = status === filter.value;
          return (
            <button
              key={filter.value || 'all'}
              type="button"
              onClick={() => {
                setStatus(filter.value);
                setPage(1);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${
                active ? 'border-black bg-black text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {filter.label}
              <span className="ml-1 tabular-nums opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[16rem] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            className={inputClass('pl-8')}
            placeholder="Number, item, SKU, brand, or person"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <div className="flex rounded-md border border-gray-300 bg-white p-0.5">
          {GROUPS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setGroup(option.value)}
              className={`rounded px-2.5 py-1.5 text-xs font-medium ${
                group === option.value ? 'bg-black text-white' : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        {error ? <p className="px-4 py-6 text-sm text-red-700">Could not load requests.</p> : null}
        {isLoading && !data ? <p className="px-4 py-6 text-sm text-gray-500">Loading…</p> : null}
        {!error && !isLoading && rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-gray-500">{q ? 'No request matches that search.' : 'No requests yet.'}</p>
        ) : null}
        {rows.length > 0
          ? groups.map((bucket) => (
          <div key={bucket.key}>
            {bucket.label ? (
              <div className="border-b border-gray-100 bg-gray-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                {bucket.label}
                <span className="ml-2 tabular-nums font-normal">{bucket.rows.length}</span>
              </div>
            ) : null}
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 text-[11px] uppercase tracking-wide text-gray-500">
                <tr>
                  {canWriteOrders ? <th className="w-10 px-3 py-2" /> : null}
                  <th className="px-3 py-2 font-medium">Request</th>
                  <th className="px-3 py-2 font-medium">Item</th>
                  <th className="px-3 py-2 font-medium">From</th>
                  <th className="px-3 py-2 text-right font-medium">Qty</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  {canReviewDemands ? <th className="px-3 py-2 font-medium">Review</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {bucket.rows.map((row) => (
                  <tr key={row.id} className="cursor-pointer hover:bg-gray-50" onClick={() => router.push(`/admin/purchasing/requests/${row.id}`)}>
                    {canWriteOrders ? (
                      <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}>
                        {canCover(row) ? (
                          <input
                            type="checkbox"
                            checked={Boolean(picked[row.id])}
                            onChange={() => toggle(row)}
                            aria-label={`Order ${row.demandNumber}`}
                          />
                        ) : null}
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap px-3 py-3">
                      <p className="font-mono text-xs text-gray-700">{row.demandNumber}</p>
                      <p className="text-[11px] text-gray-500">{formatDay(row.createdAt)}</p>
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-medium text-gray-900">{row.productTitle}</p>
                      <p className="text-[11px] text-gray-500">
                        {[row.sku, row.brand, row.departmentName].filter(Boolean).join(' · ') || (row.productId ? '' : 'Not in the catalog')}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-gray-700">
                      <p>{row.requesterName || '—'}</p>
                      <p className="text-[11px] text-gray-500">{ROLE_LABELS[row.requesterRole] || row.requesterRole || ''}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-gray-800">
                      <p>{row.qty} {row.stockUnit}</p>
                      <p className="text-[11px] text-gray-500">{row.remainingQty} left</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <DemandStatusBadge status={row.status} />
                    </td>
                    {canReviewDemands ? (
                      <td className="px-3 py-3">
                        <DemandReview demand={row} onDone={() => mutate()} />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))
          : null}
        {meta.total > (meta.limit || 50) ? (
          <div className="flex items-center justify-between border-t border-gray-200 px-4 py-2.5 text-xs text-gray-600">
            <span className="tabular-nums">Page {meta.page} of {meta.pages}</span>
            <div className="flex gap-2">
              <button type="button" disabled={meta.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded-md border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-40">Previous</button>
              <button type="button" disabled={meta.page >= meta.pages} onClick={() => setPage((p) => p + 1)} className="rounded-md border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-40">Next</button>
            </div>
          </div>
        ) : null}
      </div>

      {canWriteOrders && selected.length > 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-gray-900">Start an order</h2>
          <p className="mt-1 text-xs text-gray-500">
            {selected.length} request{selected.length === 1 ? '' : 's'}. The same item is one line. Rate starts from the last approved purchase and can be changed before submit.
          </p>
          <div className="mt-3 space-y-2">
            {selected.map((row) => (
              <label key={row.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-gray-800">
                  {row.demandNumber} · {row.productTitle}
                </span>
                <span className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={row.remainingQty}
                    value={picked[row.id]}
                    onChange={(event) =>
                      setPicked((current) => ({ ...current, [row.id]: event.target.value }))
                    }
                    className="w-24 rounded-md border border-gray-300 px-2 py-1 text-right tabular-nums"
                  />
                  <span className="text-xs text-gray-500">{row.stockUnit}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Party</p>
              {party ? (
                <div className="flex items-center justify-between rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-sm">
                  <span>{party.name}</span>
                  <button type="button" onClick={() => setParty(null)} className="text-xs text-gray-500 hover:text-gray-900">Change</button>
                </div>
              ) : (
                <div>
                  <input
                    className={inputClass()}
                    placeholder="Search parties"
                    value={partyQuery}
                    onChange={(event) => setPartyQuery(event.target.value)}
                  />
                  {partyTerm ? (
                    <ul className="mt-1 max-h-40 overflow-y-auto rounded-md border border-gray-200">
                      {(partyData?.data || []).map((hit) => (
                        <li key={hit.id}>
                          <button
                            type="button"
                            className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50"
                            onClick={() => {
                              setParty(hit);
                              setPartyQuery('');
                              setPartyTerm('');
                            }}
                          >
                            {hit.name}
                          </button>
                        </li>
                      ))}
                      {partyData && (partyData.data || []).length === 0 ? (
                        <li className="px-3 py-2 text-xs text-gray-500">No party matches.</li>
                      ) : null}
                    </ul>
                  ) : null}
                </div>
              )}
            </div>
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Branch</p>
              <select className={inputClass()} value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                <option value="">Decide later</option>
                {branches.map((branch) => (
                  <option key={branch._id || branch.id} value={branch._id || branch.id}>
                    {branch.name || branch.code}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="button"
            onClick={startOrder}
            disabled={starting || !party}
            className="mt-4 rounded-md bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-40"
          >
            {starting ? 'Starting…' : 'Start order'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
