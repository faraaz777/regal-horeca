'use client';

import { PURCHASE_ORDER_STATUS } from '@/lib/shared/purchasingConstants';

/**
 * Order stage strip. Completed + current form one overlapping chevron ribbon
 * (the “trail”). Upcoming stay plain grey labels after it.
 */
const STAGES = [
  { key: 'draft', label: 'Draft' },
  { key: 'approval', label: 'Approval' },
  { key: 'approved', label: 'Approved' },
  { key: 'placed', label: 'Placed' },
  { key: 'received', label: 'Received' },
];

function stageIndex(status) {
  switch (status) {
    case PURCHASE_ORDER_STATUS.DRAFT:
      return 0;
    case PURCHASE_ORDER_STATUS.SUBMITTED:
      return 1;
    case PURCHASE_ORDER_STATUS.APPROVED:
      return 2;
    case PURCHASE_ORDER_STATUS.PLACED:
    case PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED:
      return 3;
    case PURCHASE_ORDER_STATUS.CLOSED:
      return 4;
    default:
      return -1;
  }
}

/** Chevron open on the right; first step flat on the left. */
function clipFor(index, end) {
  if (index === 0 && index === end) {
    return 'polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%)';
  }
  if (index === 0) {
    return 'polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%)';
  }
  if (index === end && end === STAGES.length - 1) {
    return 'polygon(10px 0, 100% 0, 100% 100%, 10px 100%, 0 50%)';
  }
  return 'polygon(10px 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 10px 100%, 0 50%)';
}

export default function OrderStatusStrip({ status, className = '' }) {
  if (status === PURCHASE_ORDER_STATUS.CANCELLED) {
    return (
      <div className={`flex justify-end ${className}`}>
        <span className="rounded px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-red-700 ring-1 ring-red-200">
          Cancelled
        </span>
      </div>
    );
  }

  const active = stageIndex(status);
  if (active < 0) return null;

  const trail = STAGES.slice(0, active + 1);
  const upcoming = STAGES.slice(active + 1);

  return (
    <div className={`flex flex-wrap items-center justify-end gap-x-3 gap-y-1 ${className}`}>
      <ol className="flex items-stretch" aria-label="Order stage">
        {trail.map((stage, index) => {
          const isCurrent = index === active;
          return (
            <li
              key={stage.key}
              aria-current={isCurrent ? 'step' : undefined}
              className={`relative flex items-center px-3 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                isCurrent ? 'bg-teal-700 text-white' : 'bg-teal-700/15 text-teal-800'
              } ${index === 0 ? 'pl-3' : 'pl-4'} ${index === active ? 'pr-4' : 'pr-3'}`}
              style={{
                clipPath: clipFor(index, active),
                marginLeft: index === 0 ? 0 : -8,
                zIndex: trail.length - index,
              }}
            >
              {stage.label}
            </li>
          );
        })}
      </ol>
      {upcoming.length > 0 ? (
        <ol className="flex items-center gap-x-3" aria-hidden="true">
          {upcoming.map((stage) => (
            <li key={stage.key} className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              {stage.label}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

/** Short receipt badge for placed orders. */
export function OrderReceiptBadge({ order }) {
  if (
    order.status !== PURCHASE_ORDER_STATUS.PLACED &&
    order.status !== PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED &&
    order.status !== PURCHASE_ORDER_STATUS.CLOSED
  ) {
    return null;
  }

  let label = 'Not received';
  let tone = 'bg-gray-100 text-gray-700';
  if (order.status === PURCHASE_ORDER_STATUS.CLOSED) {
    label = 'Received';
    tone = 'bg-teal-100 text-teal-900';
  } else if (order.status === PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED) {
    label = 'Partly received';
    tone = 'bg-sky-100 text-sky-900';
  } else {
    const got = (order.lines || []).some((line) => Number(line.netReceivedQty) > 0);
    const due = (order.lines || []).some((line) => Number(line.expectedQty) > 0);
    if (got && due) {
      label = 'Partly received';
      tone = 'bg-sky-100 text-sky-900';
    } else if (got && !due) {
      label = 'Received';
      tone = 'bg-teal-100 text-teal-900';
    }
  }

  return (
    <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${tone}`}>{label}</span>
  );
}
