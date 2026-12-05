'use client';

import Link from 'next/link';
import useSWR from 'swr';
import { liveRecord } from '@/lib/hooks/useSWRConfig';
import { ArrowLeft, PackageCheck } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import ReceiveForm from '@/components/admin/purchasing/ReceiveForm';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { RECEIVABLE_ORDER_STATUSES } from '@/lib/shared/purchasingConstants';

const fetcher = (url) => adminJson(url);

const RECEIVABLE = new Set(RECEIVABLE_ORDER_STATUSES);

/**
 * Receive goods against one order. Counts are stock units. UI labels these
 * as "items"; `order.lines` are the PO line items — keep API field names.
 * Posting writes the receipt and the order line only. It never adds stock:
 * inventory does that when it puts the goods on racks.
 */
export default function ReceiveOrderPage({ params }) {
  const { id } = params;
  const { canReadOrders, canWriteReceipts, loaded } = usePurchasingAccess();
  const { data, error, isLoading } = useSWR(
    canReadOrders ? `/api/admin/purchasing/orders/${id}` : null,
    fetcher,
    liveRecord
  );
  const order = data?.data;

  if (!loaded) return <p className="text-sm text-gray-500">Loading…</p>;
  if (!canReadOrders || !canWriteReceipts) {
    return <p className="text-sm text-gray-600">You do not have access to receive goods.</p>;
  }
  if (error) return <p className="text-sm text-red-600">{error.message || 'Could not load this order.'}</p>;
  if (!order || isLoading) return <p className="text-sm text-gray-500">Loading…</p>;

  const openLines = order.lines.filter((line) => line.expectedQty > 0);
  const expecting = RECEIVABLE.has(order.status) && openLines.length > 0;
  const stillDue = openLines.reduce((sum, line) => sum + (Number(line.expectedQty) || 0), 0);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link
        href={`/admin/purchasing/orders/${id}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-gray-900"
      >
        <ArrowLeft size={16} /> {order.poNumber}
      </Link>

      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gray-900 text-white">
            <PackageCheck size={18} />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">Receive goods</h1>
            <p className="mt-0.5 truncate text-sm text-gray-600">
              <span className="font-medium text-gray-900">{order.poNumber}</span>
              {order.partyName ? ` · ${order.partyName}` : ''}
            </p>
          </div>
        </div>
        {expecting ? (
          <div className="shrink-0 text-right tabular-nums">
            <p className="text-lg font-bold text-gray-900">{stillDue}</p>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
              due · {openLines.length} {openLines.length === 1 ? 'item' : 'items'}
            </p>
          </div>
        ) : null}
      </header>

      {expecting ? (
        <ReceiveForm order={order} />
      ) : (
        <p className="rounded-2xl border border-gray-200 bg-white px-4 py-8 text-center text-sm text-gray-600">
          Nothing on this order is still expected.
        </p>
      )}
    </div>
  );
}
