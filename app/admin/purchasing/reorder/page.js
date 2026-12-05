'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import { liveList } from '@/lib/hooks/useSWRConfig';
import toast from 'react-hot-toast';
import { Search } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { inputClass } from '@/components/admin/purchasing/format';
import { formatPaise } from '@/lib/shared/formatMoney';

const fetcher = (url) => adminJson(url);

const GROUPS = [
  { value: 'none', label: 'No group' },
  { value: 'brand', label: 'Brand' },
  { value: 'department', label: 'Department' },
  { value: 'party', label: 'Party' },
];

function groupRows(rows, group) {
  if (group === 'none') return [{ key: 'all', label: '', rows }];
  const buckets = new Map();
  for (const row of rows) {
    const raw =
      group === 'brand' ? row.brand || '' : group === 'department' ? row.departmentName || '' : row.supplier?.id || '';
    const label =
      group === 'brand'
        ? row.brand || 'No brand'
        : group === 'department'
          ? row.departmentName || 'No department'
          : row.supplier?.name || 'No party';
    const key = raw || label;
    const bucket = buckets.get(key) || { key, label, rows: [] };
    bucket.rows.push(row);
    buckets.set(key, bucket);
  }
  return [...buckets.values()];
}

/**
 * Items under their minimum after counting what is already on order.
 * Grouping is this page only. The saved reorder quantity is the starting
 * figure; "to max" is the other number, used when nothing was saved.
 */
export default function ReorderPage() {
  const router = useRouter();
  const { canReadOrders, canWriteOrders, canReadRates, loaded } = usePurchasingAccess();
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
    if (q) params.set('q', q);
    return `/api/admin/purchasing/reorder?${params}`;
  }, [q, page]);

  const { data, error, isLoading } = useSWR(canReadOrders ? listUrl : null, fetcher, liveList);
  const { data: partyData } = useSWR(
    canWriteOrders && partyTerm.length >= 1
      ? `/api/admin/parties?q=${encodeURIComponent(partyTerm)}&limit=8&status=active`
      : null,
    fetcher
  );
  const { data: locationData } = useSWR(canWriteOrders ? '/api/admin/inventory/locations' : null, fetcher);

  const rows = data?.data || [];
  const meta = data?.meta || { page: 1, pages: 1, total: 0, belowMinimum: 0 };
  const groups = groupRows(rows, group);
  const selected = rows.filter((row) => picked[row.productId]);
  const branches = (locationData?.locations || []).filter((loc) => loc.level === 'branch');

  function toggle(row) {
    const next = { ...picked };
    if (next[row.productId]) delete next[row.productId];
    else next[row.productId] = row.suggestedQty;
    setPicked(next);
    const chosen = rows.filter((item) => next[item.productId]);
    const suppliers = chosen.map((item) => item.supplier).filter(Boolean);
    if (
      chosen.length > 0 &&
      suppliers.length === chosen.length &&
      suppliers.every((supplier) => supplier.id === suppliers[0].id)
    ) {
      setParty({ id: suppliers[0].id, name: suppliers[0].name });
    }
  }

  async function startOrder() {
    if (!party) {
      toast.error('Choose the party to buy from');
      return;
    }
    setStarting(true);
    try {
      const order = await adminJson('/api/admin/purchasing/reorder/start-order', {
        method: 'POST',
        body: JSON.stringify({
          partyId: party.id,
          branchId: branchId || null,
          lines: selected.map((row) => ({ productId: row.productId, qty: Number(picked[row.productId]) })),
        }),
      });
      for (const warning of order.meta?.warnings || []) toast(warning);
      toast.success(`Draft ${order.data.poNumber} created`);
      refreshAdminData();
      router.push(`/admin/purchasing/orders/${order.data.id}`);
    } catch (err) {
      toast.error(err?.message || 'Could not start the order');
      setStarting(false);
    }
  }

  if (loaded && !canReadOrders) {
    return <p className="text-sm text-gray-600">You do not have access to the reorder list.</p>;
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Reorder</h1>
        <p className="mt-1 text-sm text-gray-500">
          On hand plus what is already on order is under the minimum.
          {meta.belowMinimum ? <span className="tabular-nums"> {meta.belowMinimum} items.</span> : null}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[16rem] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            className={inputClass('pl-8')}
            placeholder="Item, SKU, brand, or department"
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

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        {error ? <p className="px-4 py-6 text-sm text-red-700">Could not load the reorder list.</p> : null}
        {isLoading && !data ? <p className="px-4 py-6 text-sm text-gray-500">Loading…</p> : null}
        {!error && !isLoading && rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-gray-500">
            {q ? 'Nothing below minimum matches that search.' : 'Nothing is below minimum.'}
          </p>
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
                      <th className="px-3 py-2 font-medium">Item</th>
                      <th className="px-3 py-2 text-right font-medium">On hand</th>
                      <th className="px-3 py-2 text-right font-medium">On order</th>
                      <th className="px-3 py-2 text-right font-medium">Requested</th>
                      <th className="px-3 py-2 text-right font-medium">Min</th>
                      <th className="px-3 py-2 text-right font-medium">Max</th>
                      <th className="px-3 py-2 text-right font-medium">Reorder</th>
                      <th className="px-3 py-2 text-right font-medium">To max</th>
                      <th className="px-3 py-2 font-medium">Supplier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {bucket.rows.map((row) => (
                      <tr key={row.productId}>
                        {canWriteOrders ? (
                          <td className="px-3 py-3">
                            <input
                              type="checkbox"
                              checked={Boolean(picked[row.productId])}
                              onChange={() => toggle(row)}
                              aria-label={`Order ${row.productTitle}`}
                            />
                          </td>
                        ) : null}
                        <td className="px-3 py-3">
                          <p className="font-medium text-gray-900">{row.productTitle}</p>
                          <p className="text-[11px] text-gray-500">
                            {[row.sku, row.brand, row.departmentName].filter(Boolean).join(' · ')}
                            {row.deadStockMarked ? ' · Dead stock' : ''}
                            {row.requestCount ? ` · ${row.requestCount} request${row.requestCount === 1 ? '' : 's'}` : ''}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-gray-800">{row.onHand}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-gray-800">{row.onOrder}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-gray-800">
                          {row.requestedQty ? row.requestedQty : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-gray-800">{row.minStock}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-gray-800">{row.maxStock}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-gray-800">{row.savedReorderQty}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-gray-800">{row.toReachMax}</td>
                        <td className="px-3 py-3 text-gray-700">
                          <p>{row.supplier?.name || '—'}</p>
                          <p className="text-[11px] text-gray-500">
                            {row.supplier?.source === 'preferred' ? 'Preferred' : row.supplier?.source === 'last' ? 'Last order' : ''}
                            {canReadRates && row.supplier?.ratePerStockUnitPaise != null
                              ? ` · ${formatPaise(row.supplier.ratePerStockUnitPaise)}`
                              : ''}
                          </p>
                        </td>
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
            Quantity starts from the saved reorder amount, or from what it takes to reach the maximum when none is saved. The rate starts from the last approved purchase and can be changed before submit.
          </p>
          <div className="mt-3 space-y-2">
            {selected.map((row) => (
              <label key={row.productId} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-gray-800">{row.productTitle}</span>
                <span className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    value={picked[row.productId]}
                    onChange={(event) => setPicked((current) => ({ ...current, [row.productId]: event.target.value }))}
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
                  <input className={inputClass()} placeholder="Search parties" value={partyQuery} onChange={(event) => setPartyQuery(event.target.value)} />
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
                  <option key={String(branch._id)} value={String(branch._id)}>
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
