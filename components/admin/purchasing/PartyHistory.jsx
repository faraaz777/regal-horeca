'use client';

import { useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { adminJson } from '@/lib/client/adminFetch';
import { OrderStatusBadge } from '@/app/admin/purchasing/orders/page';
import { formatDay } from '@/components/admin/purchasing/format';
import { formatPaise } from '@/lib/shared/formatMoney';

const fetcher = (url) => adminJson(url);

/**
 * Placed orders for one party (PO register).
 *
 * Per-item rates live on the Price history board (`PartyPriceHistory`), not here.
 */
export default function PartyHistory({ partyId, canReadRates }) {
  const [page, setPage] = useState(1);
  const url = `/api/admin/parties/${partyId}/purchases?page=${page}&limit=25`;

  const { data, error, isLoading } = useSWR(url, fetcher, { revalidateOnFocus: false });
  const rows = data?.data || [];
  const meta = data?.meta || { page: 1, pages: 1, total: 0 };

  if (error) return <p className="text-sm text-red-600">{error.message || 'Could not load purchases.'}</p>;
  if (isLoading && rows.length === 0) return <p className="text-sm text-gray-500">Loading…</p>;
  if (!isLoading && rows.length === 0) {
    return (
      <p className="rounded-lg border border-gray-200 bg-white px-4 py-8 text-center text-sm text-gray-500">
        No placed orders yet. A draft does not count.
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
      <table className="min-w-full divide-y divide-gray-200 text-sm">
        <thead className="bg-gray-50 text-left text-[11px] uppercase tracking-wide text-gray-500">
          <tr>
            <th className="px-4 py-2.5 font-semibold">Order</th>
            <th className="px-4 py-2.5 font-semibold">Approved</th>
            <th className="px-4 py-2.5 text-right font-semibold">Total</th>
            <th className="px-4 py-2.5 font-semibold">Received</th>
            <th className="px-4 py-2.5 font-semibold">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((row) => (
            <tr key={row.id} className="hover:bg-gray-50">
              <td className="px-4 py-3">
                <Link
                  href={`/admin/purchasing/orders/${row.id}`}
                  className="font-mono text-xs text-gray-800 hover:underline"
                >
                  {row.poNumber}
                </Link>
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-gray-600">{formatDay(row.approvedAt)}</td>
              <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                {canReadRates && row.totalPaise != null ? formatPaise(row.totalPaise) : '—'}
              </td>
              <td className="whitespace-nowrap px-4 py-3 tabular-nums text-gray-600">
                {row.netReceivedStockQty} / {row.orderedStockQty}
              </td>
              <td className="px-4 py-3">
                <OrderStatusBadge status={row.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {meta.pages > 1 ? (
        <div className="flex justify-end gap-2 border-t border-gray-200 px-4 py-2.5 text-xs">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-md border border-gray-300 px-3 py-1 disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page >= meta.pages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-md border border-gray-300 px-3 py-1 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}
