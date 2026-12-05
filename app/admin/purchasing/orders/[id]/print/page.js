'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import useSWR from 'swr';
import { adminJson } from '@/lib/client/adminFetch';
import { formatDay } from '@/components/admin/purchasing/format';
import { formatPaise } from '@/lib/shared/formatMoney';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import regalLogo from '@/components/new/regalLogo.png';

const fetcher = (url) => adminJson(url);

/**
 * Calendar dates from the API are YYYY-MM-DD. Parsing those as Date UTC
 * shifts the day in India, so treat them as local calendar days.
 */
function displayDate(value) {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  return formatDay(value);
}

/**
 * Printable purchase order — document layout inspired by Odoo PO PDF:
 * buyer (us) left, vendor right, title, date row, line table, right-aligned totals.
 * Browser print dialog is the PDF path. Amounts follow purchasing:rates:read.
 */
export default function PurchaseOrderPrintPage() {
  const { id } = useParams();
  const { canReadOrders, canReadRates } = usePurchasingAccess();
  const { data, error, isLoading } = useSWR(
    canReadOrders && id ? `/api/admin/purchasing/orders/${id}` : null,
    fetcher
  );
  const order = data?.data;

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={`/admin/purchasing/orders/${id}`} className="text-sm text-gray-600 hover:underline">
          ← {order?.poNumber || 'Order'}
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-lg bg-black px-4 py-2 text-sm text-white"
        >
          Print / Save PDF
        </button>
      </div>

      {error ? <p className="text-sm text-red-600">{error.message}</p> : null}
      {isLoading || !order ? <p className="text-sm text-gray-500">Loading…</p> : null}

      {order ? (
        <article className="rounded-lg border border-gray-200 bg-white px-8 py-8 text-gray-900 print:border-0 print:px-0 print:py-0">
          {/* Buyer (Regal) left · Vendor right */}
          <header className="flex items-start justify-between gap-8">
            <div className="flex items-start gap-3">
              <Image
                src={regalLogo}
                alt="Regal HoReCa"
                width={120}
                height={48}
                className="h-10 w-auto object-contain"
                priority
              />
              <div>
                <p className="text-base font-semibold text-gray-900">Regal Horeca</p>
                {order.branchName ? (
                  <p className="mt-0.5 text-sm text-gray-600">Receive into {order.branchName}</p>
                ) : null}
              </div>
            </div>
            <div className="max-w-xs text-right text-sm">
              <p className="font-semibold text-gray-900">{order.partyName}</p>
              {order.partyPhone ? <p className="mt-0.5 text-gray-600">{order.partyPhone}</p> : null}
              {order.partyGstin ? <p className="mt-0.5 text-gray-600">GSTIN {order.partyGstin}</p> : null}
              {order.partyCode ? (
                <p className="mt-0.5 font-mono text-[11px] text-gray-400">{order.partyCode}</p>
              ) : null}
            </div>
          </header>

          <h1 className="mt-10 text-3xl font-semibold tracking-tight text-gray-900">
            Purchase Order #{order.poNumber}
          </h1>

          <div className="mt-6 grid gap-4 border-b border-gray-300 pb-4 text-sm sm:grid-cols-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Buyer</p>
              <p className="mt-1 text-gray-900">{order.createdBy || '—'}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Order date</p>
              <p className="mt-1 text-gray-900">{displayDate(order.createdAt)}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Expected arrival
              </p>
              <p className="mt-1 text-gray-900">{displayDate(order.expectedDeliveryDate)}</p>
            </div>
          </div>

          <table className="mt-2 w-full table-fixed text-sm">
            <colgroup>
              <col />
              <col style={{ width: '5.5rem' }} />
              {canReadRates ? <col style={{ width: '6.5rem' }} /> : null}
              {canReadRates ? <col style={{ width: '4.5rem' }} /> : null}
              {canReadRates ? <col style={{ width: '6.5rem' }} /> : null}
            </colgroup>
            <thead>
              <tr className="border-b border-gray-300 text-left text-[11px] uppercase tracking-wide text-gray-500">
                <th className="py-2.5 pr-3 font-semibold">Description</th>
                <th className="py-2.5 text-right font-semibold">Qty</th>
                {canReadRates ? (
                  <th className="py-2.5 text-right font-semibold">Unit price</th>
                ) : null}
                {canReadRates ? (
                  <th className="py-2.5 text-right font-semibold">Taxes</th>
                ) : null}
                {canReadRates ? (
                  <th className="py-2.5 text-right font-semibold">Amount</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {order.lines.map((line) => (
                <tr key={line.id} className="align-top">
                  <td className="py-3 pr-3">
                    <p className="font-medium text-gray-900">{line.productTitle}</p>
                    {line.sku ? (
                      <p className="mt-0.5 font-mono text-[11px] text-gray-500">{line.sku}</p>
                    ) : null}
                    {line.demands?.length ? (
                      <p className="mt-0.5 text-[11px] text-gray-500">
                        {line.demands.map((demand) => demand.number).filter(Boolean).join(', ')}
                      </p>
                    ) : null}
                  </td>
                  <td className="py-3 text-right tabular-nums text-gray-900">
                    {line.orderQty} {line.orderUnit}
                    {line.unitsPerOrderUnit > 1 ? (
                      <span className="mt-0.5 block text-[11px] text-gray-500">
                        {line.orderedQty} {line.stockUnit}
                      </span>
                    ) : null}
                  </td>
                  {canReadRates ? (
                    <td className="py-3 text-right tabular-nums text-gray-900">
                      {line.ratePerOrderUnitPaise == null
                        ? '—'
                        : formatPaise(line.ratePerOrderUnitPaise)}
                    </td>
                  ) : null}
                  {canReadRates ? (
                    <td className="py-3 text-right tabular-nums text-gray-600">
                      {line.gstPercent ? `${Number(line.gstPercent).toFixed(2)}%` : '—'}
                    </td>
                  ) : null}
                  {canReadRates ? (
                    <td className="py-3 text-right tabular-nums text-gray-900">
                      {line.totalPaise == null ? '—' : formatPaise(line.totalPaise)}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-2 border-t border-gray-300 pt-4">
            <div className="flex flex-col gap-6 sm:flex-row sm:justify-between">
              <div className="min-w-0 flex-1 text-sm text-gray-700">
                {order.notes ? (
                  <>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                      Notes
                    </p>
                    <p className="mt-1 whitespace-pre-line">{order.notes}</p>
                  </>
                ) : null}
              </div>

              {canReadRates && order.totalPaise != null ? (
                <dl className="ml-auto w-full max-w-xs space-y-1.5 text-sm">
                  {order.subtotalPaise != null ? (
                    <div className="flex justify-between gap-6 tabular-nums">
                      <dt className="text-gray-500">Untaxed amount</dt>
                      <dd className="text-gray-900">{formatPaise(order.subtotalPaise)}</dd>
                    </div>
                  ) : null}
                  {order.gstPaise ? (
                    <div className="flex justify-between gap-6 tabular-nums">
                      <dt className="text-gray-500">GST</dt>
                      <dd className="text-gray-900">{formatPaise(order.gstPaise)}</dd>
                    </div>
                  ) : null}
                  <div className="flex justify-between gap-6 border-t border-gray-900 pt-2 text-base font-semibold tabular-nums">
                    <dt>Total</dt>
                    <dd>{formatPaise(order.totalPaise)}</dd>
                  </div>
                </dl>
              ) : null}
            </div>
          </div>
        </article>
      ) : null}
    </div>
  );
}
