'use client';

import useSWR from 'swr';
import { adminJson } from '@/lib/client/adminFetch';
import { formatDay } from '@/components/admin/purchasing/format';

const fetcher = (url) => adminJson(url);

/**
 * Receipts and returns already posted against one order. Read-only: a receipt
 * is not edited after it is posted.
 */
export default function OrderReceiptList({ orderId, enabled }) {
  const { data: receipts } = useSWR(enabled ? `/api/admin/purchasing/orders/${orderId}/receipts?limit=20` : null, fetcher);
  const { data: returns } = useSWR(enabled ? `/api/admin/purchasing/orders/${orderId}/returns?limit=20` : null, fetcher);
  const { data: putAways } = useSWR(enabled ? `/api/admin/purchasing/orders/${orderId}/put-aways?limit=20` : null, fetcher);
  const receiptRows = receipts?.data || [];
  const returnRows = returns?.data || [];
  const putAwayRows = putAways?.data || [];
  if (!receiptRows.length && !returnRows.length && !putAwayRows.length) return null;

  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-400">Receipts, put-away and returns</h2>
      {receiptRows.length > 0 ? (
        <ul className="space-y-3">
          {receiptRows.map((receipt) => (
            <li key={receipt.id} className="text-sm">
              <p className="font-medium text-gray-900">
                {receipt.grnNumber}
                <span className="font-normal text-gray-500"> · {formatDay(receipt.receivedAt)}{receipt.receivedBy ? ` · ${receipt.receivedBy}` : ''}</span>
              </p>
              {receipt.notes ? <p className="text-xs text-gray-500">{receipt.notes}</p> : null}
              <ul className="mt-1 space-y-0.5 text-gray-700">
                {receipt.lines.map((line) => (
                  <li key={`${receipt.id}-${line.lineId}`} className="tabular-nums">
                    {line.productTitle}: {line.acceptedQty} accepted
                    {line.rejectedQty ? `, ${line.rejectedQty} rejected` : ''} {line.stockUnit}
                    {line.placements.length ? ` · ${line.placements.map((p) => `${p.locationPath} ${p.qty}`).join(', ')}` : ''}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}
      {putAwayRows.length > 0 ? (
        <ul className={`space-y-2 ${receiptRows.length ? 'mt-4 border-t border-gray-100 pt-3' : ''}`}>
          {putAwayRows.map((row) => (
            <li key={row.id} className="text-sm text-gray-800">
              <span className="font-medium">{row.putAwayNumber}</span>
              <span className="text-gray-500"> · {formatDay(row.putAt)}{row.putBy ? ` · ${row.putBy}` : ''}</span>
              <span className="tabular-nums"> · {row.qty} {row.stockUnit} of {row.productTitle} put on racks</span>
              {row.placements.length ? (
                <span className="block text-xs text-gray-500">{row.placements.map((p) => `${p.locationPath} ${p.qty}`).join(', ')}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {returnRows.length > 0 ? (
        <ul className={`space-y-2 ${receiptRows.length || putAwayRows.length ? 'mt-4 border-t border-gray-100 pt-3' : ''}`}>
          {returnRows.map((row) => (
            <li key={row.id} className="text-sm text-gray-800">
              <span className="font-medium">{row.returnNumber}</span>
              <span className="text-gray-500"> · {formatDay(row.returnedAt)}</span>
              <span className="tabular-nums"> · {row.qty} {row.stockUnit} of {row.productTitle}</span>
              <span className="text-gray-500"> · {row.replacementExpected ? 'replacement expected' : 'no replacement'}</span>
              {row.locationPath ? (
                <span className="block text-xs text-gray-500">
                  {row.source === 'receiving' ? 'From receiving, no stock moved' : row.locationPath}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
