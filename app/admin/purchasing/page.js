'use client';

import Link from 'next/link';
import useSWR from 'swr';
import { liveRecord } from '@/lib/hooks/useSWRConfig';
import { adminJson } from '@/lib/client/adminFetch';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';

const fetcher = (url) => adminJson(url);

const CARDS = [
  {
    key: 'awaitingApproval',
    label: 'Awaiting approval',
    hint: 'Submitted and waiting for Super Admin',
    href: '/admin/purchasing/orders?status=submitted',
  },
  {
    key: 'openOrders',
    label: 'Open orders',
    hint: 'Placed with the supplier, including those partly received',
    href: '/admin/purchasing/orders?status=open',
  },
  {
    key: 'overdue',
    label: 'Overdue',
    hint: 'Open lines past their delivery date',
    href: '/admin/purchasing/deliveries?section=overdue',
  },
  {
    key: 'dueToday',
    label: 'Due today',
    hint: 'Open lines dated today',
    href: '/admin/purchasing/deliveries?section=today',
  },
  {
    key: 'requestsToReview',
    label: 'Requests to review',
    hint: 'Raised and not yet decided',
    href: '/admin/purchasing/requests?status=open',
  },
  {
    key: 'belowMinimum',
    label: 'Below minimum',
    hint: 'On hand plus on order is under the minimum',
    href: '/admin/purchasing/reorder',
  },
];

/**
 * Purchasing home. Six counts, each a link. No charts.
 */
export default function PurchasingOverviewPage() {
  const { canReadOrders, loaded } = usePurchasingAccess();
  const { data, error, isLoading } = useSWR(canReadOrders ? '/api/admin/purchasing/overview' : null, fetcher, liveRecord);
  const counts = data?.data || {};

  if (loaded && !canReadOrders) {
    return <p className="text-sm text-gray-600">You do not have access to purchasing.</p>;
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Purchasing</h1>
        <p className="mt-1 text-sm text-gray-500">What needs attention. Each number opens its list.</p>
      </div>
      {error ? <p className="text-sm text-red-700">Could not load the counts.</p> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CARDS.map((card) => (
          <Link
            key={card.key}
            href={card.href}
            className="block rounded-lg border border-gray-200 bg-white p-5 hover:border-gray-400"
          >
            <h2 className="text-sm font-medium text-gray-500">{card.label}</h2>
            <p className="mt-2 text-3xl font-bold tabular-nums text-gray-900">
              {isLoading || error ? '—' : counts[card.key] ?? 0}
            </p>
            <p className="mt-1 text-xs text-gray-500">{card.hint}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
