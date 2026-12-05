'use client';

import Link from 'next/link';
import useSWR, { mutate as globalMutate } from 'swr';
import { adminJson } from '@/lib/client/adminFetch';
import { TASKS_KEY, TASKS_SUMMARY_KEY } from '@/lib/client/notificationKeys';
import ApprovalQueue from '@/components/admin/purchasing/ApprovalQueue';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { formatDay } from '@/components/admin/purchasing/format';

const fetcher = (url) => adminJson(url);

/**
 * Super Admin's to-do list: only what needs a decision right now.
 *
 * Nothing here is a stored notice. Every row is read live, so a task leaves
 * the page when it is done and there is no history to clear or mark read.
 * What happened before lives on each order's "Who did what" timeline.
 *
 * Other roles do not use this page: a buyer watches their own order tabs,
 * and the person who raised a request watches that request.
 */
export default function NotificationsPage() {
  const { canApproveOrders, loaded } = usePurchasingAccess();
  const { data, error, isLoading, mutate } = useSWR(canApproveOrders ? TASKS_KEY : null, fetcher, {
    revalidateOnFocus: true,
    refreshInterval: 20000,
  });

  const tasks = data?.data;
  const counts = tasks?.counts;

  function refresh() {
    mutate();
    // The sidebar badge shares this count, so it drops right away.
    globalMutate(TASKS_SUMMARY_KEY);
  }

  if (loaded && !canApproveOrders) {
    return (
      <div className="space-y-2">
        <h1 className="text-2xl font-bold text-gray-900">Notifications</h1>
        <p className="text-sm text-gray-600">Nothing needs your action here.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Needs your action</h1>
        <p className="mt-1 text-sm text-gray-600">{summaryLine(counts, isLoading)}</p>
      </div>

      {error ? <p className="text-sm text-red-600">{error.message || 'Could not load your tasks.'}</p> : null}

      {counts && counts.total === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white px-4 py-10 text-center">
          <p className="text-sm font-medium text-gray-900">All caught up</p>
          <p className="mt-1 text-sm text-gray-500">No orders to approve, no late deliveries, no repeat requests.</p>
        </div>
      ) : null}

      {tasks?.approvals.length ? (
        <TaskSection title="Waiting for your approval" shown={tasks.approvals.length} total={counts.approvals}>
          <ApprovalQueue rows={tasks.approvals} onDone={refresh} />
        </TaskSection>
      ) : null}

      {tasks?.overdue.length ? (
        <TaskSection title="Deliveries running late" shown={tasks.overdue.length} total={counts.overdue}>
          <ul className="divide-y divide-gray-100">
            {tasks.overdue.map((row) => (
              <li key={row.orderId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">
                    {row.poNumber}
                    <span className="font-normal text-gray-600"> · {row.partyName || 'No supplier'}</span>
                  </p>
                  <p className="truncate text-xs text-gray-500">
                    {row.productTitle}
                    {row.lineCount > 1 ? ` and ${row.lineCount - 1} more` : ''}
                    {' · '}
                    <span className="font-medium text-red-600">
                      {row.daysLate} {row.daysLate === 1 ? 'day' : 'days'} late
                    </span>
                    {row.oldestDate ? ` (promised ${formatDay(row.oldestDate)})` : ''}
                  </p>
                </div>
                <Link
                  href={`/admin/purchasing/orders/${row.orderId}`}
                  className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                >
                  Open order
                </Link>
              </li>
            ))}
          </ul>
        </TaskSection>
      ) : null}

      {tasks?.duplicates.length ? (
        <TaskSection title="Same item requested more than once" shown={tasks.duplicates.length} total={counts.duplicates}>
          <ul className="divide-y divide-gray-100">
            {tasks.duplicates.map((row) => (
              <li key={row.productId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900">{row.productTitle}</p>
                  <p className="text-xs text-gray-500">
                    {row.requestCount} requests · {row.totalQty} {row.stockUnit} in total
                  </p>
                </div>
                <Link
                  href={`/admin/purchasing/requests/${row.firstDemandId}`}
                  className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                >
                  Open request
                </Link>
              </li>
            ))}
          </ul>
        </TaskSection>
      ) : null}
    </div>
  );
}

function TaskSection({ title, shown, total, children }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-gray-900">
        {title}
        <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{total}</span>
      </h2>
      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">{children}</div>
      {total > shown ? <p className="text-xs text-gray-500">Showing {shown} of {total}.</p> : null}
    </section>
  );
}

/** One line of counts under the title, so the page is understood before it is read. */
function summaryLine(counts, loading) {
  if (!counts) return loading ? 'Loading…' : '';
  if (counts.total === 0) return 'All caught up';
  const parts = [];
  if (counts.approvals) parts.push(`${counts.approvals} to approve`);
  if (counts.overdue) parts.push(`${counts.overdue} late`);
  if (counts.duplicates) parts.push(`${counts.duplicates} repeat ${counts.duplicates === 1 ? 'request' : 'requests'}`);
  return parts.join(' · ');
}
