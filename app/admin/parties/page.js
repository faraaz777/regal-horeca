'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import { liveList } from '@/lib/hooks/useSWRConfig';
import toast from 'react-hot-toast';
import { Plus, Search, Trash2 } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import PartyDialog from '@/components/admin/purchasing/PartyDialog';
import PartyForm from '@/components/admin/purchasing/PartyForm';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { formatDay } from '@/components/admin/purchasing/format';

const fetcher = (url) => adminJson(url);

const FILTERS = [
  { value: 'all', label: 'All parties' },
  { value: 'suppliers', label: 'Suppliers' },
];

const STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'all', label: 'All' },
];

/**
 * Party list
 *
 * "Suppliers" means at least one approved purchase order names the party. A
 * party does not get a supplier flag by being created; the filter follows the
 * order history.
 */
export default function PartiesPage() {
  const router = useRouter();
  const { canReadParties, canWriteParties, canDeleteParties, loaded } = usePurchasingAccess();

  const [filter, setFilter] = useState('all');
  const [status, setStatus] = useState('active');
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const listUrl = useMemo(() => {
    const params = new URLSearchParams({ filter, status, page: String(page), limit: '25' });
    if (q) params.set('q', q);
    return `/api/admin/parties?${params}`;
  }, [filter, status, page, q]);

  const { data, error, isLoading, mutate } = useSWR(canReadParties ? listUrl : null, fetcher, liveList);

  const rows = data?.data || [];
  const meta = data?.meta || { page: 1, pages: 1, total: 0 };

  const closePanel = useCallback(() => setCreating(false), []);

  async function handleCreate(payload) {
    setSaving(true);
    try {
      const res = await adminJson('/api/admin/parties', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const { catalogRequested = 0, catalogAdded = 0 } = res.data;
      toast.success(
        catalogAdded > 0 ? `Party ${res.data.code} created with ${catalogAdded} catalog items` : `Party ${res.data.code} created`
      );
      if (catalogAdded < catalogRequested) {
        toast.error('Some catalog items could not be saved. Add them from the Products tab.');
      }
      setCreating(false);
      refreshAdminData();
      router.push(`/admin/parties/${res.data.id}`);
    } catch (err) {
      toast.error(err.message || 'Could not create the party');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(event, row) {
    // The row itself opens the profile; deleting must not also navigate.
    event.stopPropagation();
    if (!window.confirm(`Permanently delete ${row.name} (${row.code}) and its catalog items? This cannot be undone.`)) {
      return;
    }
    try {
      await adminJson(`/api/admin/parties/${row.id}`, { method: 'DELETE' });
      toast.success(`Party ${row.code} deleted`);
      refreshAdminData();
      mutate();
    } catch (err) {
      // A party with orders or receipts is refused by the server with the reason.
      toast.error(err.message || 'Could not delete the party');
    }
  }

  if (loaded && !canReadParties) {
    return <p className="text-sm text-gray-600">You do not have access to parties.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Parties</h1>
          <p className="mt-1 text-sm text-gray-500">
            Businesses you buy from. A party becomes a supplier after its first approved order.
          </p>
        </div>
        {canWriteParties ? (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex items-center gap-2 rounded-md bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            <Plus size={16} /> New party
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-lg bg-gray-100 p-1" role="tablist" aria-label="Party filter">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={filter === item.value}
              onClick={() => {
                setFilter(item.value);
                setPage(1);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                filter === item.value ? 'bg-black text-white' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <select
          aria-label="Status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
          className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-700"
        >
          {STATUSES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <div className="relative ml-auto w-full max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Name, code, GSTIN or contact"
            className="w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-black/10"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500">
              <th className="px-4 py-2.5 font-semibold">Code</th>
              <th className="px-4 py-2.5 font-semibold">Party</th>
              <th className="px-4 py-2.5 font-semibold">GSTIN</th>
              <th className="px-4 py-2.5 font-semibold">Phone</th>
              <th className="px-4 py-2.5 font-semibold">Last order</th>
              <th className="px-4 py-2.5 font-semibold">Status</th>
              {canDeleteParties ? <th className="px-4 py-2.5" /> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm">
            {error ? (
              <tr>
                <td colSpan={canDeleteParties ? 7 : 6} className="px-4 py-8 text-center text-red-600">
                  {error.message || 'Could not load parties.'}
                </td>
              </tr>
            ) : null}
            {!error && isLoading && rows.length === 0 ? (
              <tr>
                <td colSpan={canDeleteParties ? 7 : 6} className="px-4 py-8 text-center text-gray-500">Loading…</td>
              </tr>
            ) : null}
            {!error && !isLoading && rows.length === 0 ? (
              <tr>
                <td colSpan={canDeleteParties ? 7 : 6} className="px-4 py-8 text-center text-gray-500">
                  {q ? 'No party matches that search.' : 'No parties yet.'}
                </td>
              </tr>
            ) : null}
            {rows.map((row) => (
              <tr
                key={row.id}
                onClick={() => router.push(`/admin/parties/${row.id}`)}
                className="cursor-pointer hover:bg-gray-50"
              >
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-gray-500">
                  <Link href={`/admin/parties/${row.id}`} onClick={(e) => e.stopPropagation()}>
                    {row.code}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <p className="font-medium text-gray-900">{row.name}</p>
                  {row.legalName && row.legalName !== row.name ? (
                    <p className="text-xs text-gray-500">{row.legalName}</p>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-gray-600">{row.gstin || '—'}</td>
                <td className="whitespace-nowrap px-4 py-3 tabular-nums text-gray-600">{row.phone || '—'}</td>
                <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                  {row.lastOrderedAt ? formatDay(row.lastOrderedAt) : <span className="text-gray-400">No orders yet</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      row.isActive ? 'bg-green-100 text-green-900' : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    {row.isActive ? 'Active' : 'Inactive'}
                  </span>
                </td>
                {canDeleteParties ? (
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={(event) => handleDelete(event, row)}
                      className="rounded-md p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Delete ${row.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>

        {meta.total > meta.limit ? (
          <div className="flex items-center justify-between border-t border-gray-200 px-4 py-2.5 text-xs text-gray-600">
            <span className="tabular-nums">
              Page {meta.page} of {meta.pages} · {meta.total} parties
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={meta.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={meta.page >= meta.pages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-md border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {creating ? (
        <PartyDialog label="New party" onClose={closePanel}>
          <PartyForm
            submitting={saving}
            submitLabel="Create party"
            onSubmit={handleCreate}
            onCancel={closePanel}
          />
        </PartyDialog>
      ) : null}
    </div>
  );
}
