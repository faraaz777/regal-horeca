'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import useSWR from 'swr';
import { liveRecord } from '@/lib/hooks/useSWRConfig';
import { ArrowLeft } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import DemandReview from '@/components/admin/purchasing/DemandReview';
import { DemandStatusBadge } from '@/app/admin/purchasing/requests/page';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { formatDay } from '@/components/admin/purchasing/format';
import { ROLE_LABELS } from '@/lib/shared/roles';

const fetcher = (url) => adminJson(url);

export default function PurchaseRequestPage() {
  const params = useParams();
  const { canReviewDemands, canReadDemands, canCreateDemands, canReadOrders, loaded } = usePurchasingAccess();
  const canList = canReadDemands || canCreateDemands;
  const { data, error, isLoading, mutate } = useSWR(
    canList && params?.id ? `/api/admin/purchasing/demands/${params.id}` : null,
    fetcher,
    liveRecord
  );
  const demand = data?.data;

  if (loaded && !canList) {
    return <p className="text-sm text-gray-600">You do not have access to purchase requests.</p>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/admin/purchasing/requests" className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
        <ArrowLeft size={14} />
        Requests
      </Link>
      {isLoading ? <p className="text-sm text-gray-500">Loading…</p> : null}
      {error ? <p className="text-sm text-red-700">{error.message || 'Could not load this request.'}</p> : null}
      {demand ? (
        <div className="space-y-4 rounded-lg border border-gray-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-xs text-gray-500">{demand.demandNumber}</p>
              <h1 className="mt-1 text-2xl font-bold text-gray-900">{demand.productTitle}</h1>
              <p className="mt-1 text-sm text-gray-500">
                {[demand.sku, demand.brand, demand.departmentName].filter(Boolean).join(' · ') ||
                  (demand.productId ? '' : 'Not in the catalog')}
              </p>
            </div>
            <DemandStatusBadge status={demand.status} />
          </div>

          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-gray-500">Asked</dt>
              <dd className="mt-1 tabular-nums font-medium text-gray-900">{demand.qty} {demand.stockUnit}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-gray-500">On an order</dt>
              <dd className="mt-1 tabular-nums font-medium text-gray-900">{demand.allocatedQty} {demand.stockUnit}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-gray-500">Received</dt>
              <dd className="mt-1 tabular-nums font-medium text-gray-900">{demand.receivedQty} {demand.stockUnit}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-gray-500">Still to buy</dt>
              <dd className="mt-1 tabular-nums font-medium text-gray-900">{demand.remainingQty} {demand.stockUnit}</dd>
            </div>
          </dl>

          <div className="text-sm">
            <p className="text-[11px] uppercase tracking-wide text-gray-500">Why</p>
            <p className="mt-1 text-gray-800">{demand.reason}</p>
          </div>

          <div className="text-sm text-gray-600">
            Raised by {demand.requesterName || 'someone'}
            {demand.requesterRole ? ` · ${ROLE_LABELS[demand.requesterRole] || demand.requesterRole}` : ''}
            {' · '}
            {formatDay(demand.createdAt)}
          </div>

          {demand.reviewNote ? (
            <div className="rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-700">
              <p className="text-[11px] uppercase tracking-wide text-gray-500">Review note</p>
              <p className="mt-1">{demand.reviewNote}</p>
            </div>
          ) : null}

          {demand.orders?.length ? (
            <div>
              <p className="text-[11px] uppercase tracking-wide text-gray-500">Orders</p>
              <ul className="mt-2 space-y-1 text-sm">
                {demand.orders.map((order) => (
                  <li key={order.id}>
                    {canReadOrders ? (
                      <Link href={`/admin/purchasing/orders/${order.id}`} className="font-mono text-xs text-gray-800 hover:underline">
                        {order.poNumber}
                      </Link>
                    ) : (
                      <span className="font-mono text-xs text-gray-800">{order.poNumber}</span>
                    )}
                    <span className="text-gray-600">
                      {' '}
                      · {order.partyName} · <span className="tabular-nums">{order.qty}</span> {demand.stockUnit}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {canReviewDemands ? <DemandReview demand={demand} onDone={() => mutate()} /> : null}
        </div>
      ) : null}
    </div>
  );
}
