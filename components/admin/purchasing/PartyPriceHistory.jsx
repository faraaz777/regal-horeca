'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { adminJson } from '@/lib/client/adminFetch';
import { formatDay } from '@/components/admin/purchasing/format';
import { formatPaise } from '@/lib/shared/formatMoney';

const fetcher = (url) => adminJson(url);

function rupees(paise) {
  if (paise == null) return null;
  return Number(paise) / 100;
}

function shortDate(value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Party price board — one item at a time.
 *
 * Left: items this party has placed. Right: current / range / latest PO,
 * a rate graph (stock-unit paise), and the observation table.
 */
export default function PartyPriceHistory({ partyId, canReadRates }) {
  const [selectedId, setSelectedId] = useState(null);

  const { data: listData, error: listError, isLoading: listLoading } = useSWR(
    partyId ? `/api/admin/parties/${partyId}/prices` : null,
    fetcher,
    { revalidateOnFocus: false }
  );
  const items = listData?.data || [];

  useEffect(() => {
    if (!items.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !items.some((row) => row.productId === selectedId)) {
      setSelectedId(items[0].productId);
    }
  }, [items, selectedId]);

  const { data: detailData, error: detailError, isLoading: detailLoading } = useSWR(
    partyId && selectedId ? `/api/admin/parties/${partyId}/prices?productId=${selectedId}` : null,
    fetcher,
    { revalidateOnFocus: false }
  );
  const detail = detailData?.data;
  const series = detail?.series || [];
  const summary = detail?.summary;

  const chartData = useMemo(
    () =>
      series.map((point) => ({
        ...point,
        label: shortDate(point.at),
        rate: rupees(point.ratePaise),
      })),
    [series]
  );

  if (listError) {
    return <p className="text-sm text-red-600">{listError.message || 'Could not load price history.'}</p>;
  }
  if (listLoading && items.length === 0) {
    return <p className="text-sm text-gray-500">Loading…</p>;
  }
  if (!listLoading && items.length === 0) {
    return (
      <p className="rounded-lg border border-gray-200 bg-white px-4 py-8 text-center text-sm text-gray-500">
        No placed rates yet. Place an order with this party to start a price trail.
      </p>
    );
  }

  const delta = summary?.deltaPaise;
  const deltaDown = delta != null && delta < 0;
  const deltaUp = delta != null && delta > 0;

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
      <div className="grid min-h-[22rem] lg:grid-cols-[minmax(14rem,18rem)_minmax(0,1fr)]">
        <aside className="border-b border-gray-100 lg:border-b-0 lg:border-r lg:border-gray-100">
          <p className="border-b border-gray-100 px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
            Tracked items
          </p>
          <ul className="max-h-[28rem] overflow-y-auto">
            {items.map((row) => {
              const active = row.productId === selectedId;
              return (
                <li key={row.productId}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(row.productId)}
                    className={`flex w-full items-start gap-2 border-l-2 px-3 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-teal-700 bg-teal-50/80'
                        : 'border-transparent hover:bg-gray-50'
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-gray-900" title={row.productTitle}>
                        {row.productTitle || 'Item'}
                      </span>
                      <span className="block truncate font-mono text-[10px] text-gray-400">
                        {row.sku || 'No SKU'}
                      </span>
                    </span>
                    {canReadRates ? (
                      <span className="shrink-0 text-[12px] tabular-nums text-gray-700">
                        {row.lastRatePaise == null ? '—' : formatPaise(row.lastRatePaise)}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        <section className="flex min-w-0 flex-col">
          {detailError ? (
            <p className="p-4 text-sm text-red-600">{detailError.message || 'Could not load this item.'}</p>
          ) : null}
          {detailLoading && !detail ? (
            <p className="p-4 text-sm text-gray-500">Loading item…</p>
          ) : null}

          {detail ? (
            <>
              <div className="grid gap-0 border-b border-gray-100 sm:grid-cols-3">
                <div className="border-b border-gray-100 px-4 py-3 sm:border-b-0 sm:border-r sm:border-gray-100">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                    Current unit rate
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-gray-900">
                    {canReadRates && summary?.currentPaise != null
                      ? `${formatPaise(summary.currentPaise)} / ${detail.product.stockUnit}`
                      : '—'}
                  </p>
                  {canReadRates && delta != null ? (
                    <p
                      className={`mt-0.5 text-[11px] tabular-nums ${
                        deltaDown ? 'text-teal-700' : deltaUp ? 'text-amber-700' : 'text-gray-400'
                      }`}
                    >
                      {delta === 0
                        ? 'Same as previous order'
                        : `${deltaDown ? '↓' : '↑'} ${formatPaise(Math.abs(delta))} since previous order`}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-gray-400">vs previous placed order</p>
                  )}
                </div>
                <div className="border-b border-gray-100 px-4 py-3 sm:border-b-0 sm:border-r sm:border-gray-100">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Price range</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-gray-900">
                    {canReadRates && summary?.lowPaise != null
                      ? `${formatPaise(summary.lowPaise)} — ${formatPaise(summary.highPaise)}`
                      : '—'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-gray-400">
                    {summary?.observations || 0} placed observation
                    {(summary?.observations || 0) === 1 ? '' : 's'}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Latest order</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-gray-900">
                    {summary?.latestPoNumber || '—'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-gray-400">{formatDay(summary?.latestOrderedAt)}</p>
                </div>
              </div>

              <div className="border-b border-gray-100 px-3 py-3">
                {canReadRates && chartData.some((point) => point.rate != null) ? (
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="partyRateFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#0f766e" stopOpacity={0.25} />
                            <stop offset="100%" stopColor="#0f766e" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 10, fill: '#9ca3af' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 10, fill: '#9ca3af' }}
                          axisLine={false}
                          tickLine={false}
                          width={48}
                          tickFormatter={(value) => `₹${Number(value).toFixed(0)}`}
                          domain={['auto', 'auto']}
                        />
                        <Tooltip
                          contentStyle={{
                            fontSize: 12,
                            borderRadius: 8,
                            border: '1px solid #e5e7eb',
                          }}
                          formatter={(value) => [`₹${Number(value).toFixed(2)} / ${detail.product.stockUnit}`, 'Rate']}
                          labelFormatter={(_, payload) => payload?.[0]?.payload?.poNumber || ''}
                        />
                        <Area
                          type="monotone"
                          dataKey="rate"
                          stroke="#0f766e"
                          strokeWidth={2}
                          fill="url(#partyRateFill)"
                          dot={{ r: 3, fill: '#0f766e', strokeWidth: 0 }}
                          activeDot={{ r: 4 }}
                          connectNulls
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="py-10 text-center text-sm text-gray-500">
                    {canReadRates
                      ? 'Not enough rate points to plot yet.'
                      : 'You do not have permission to view purchase rates.'}
                  </p>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead className="bg-gray-50 text-left text-[10px] uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">Order</th>
                      <th className="px-3 py-2 text-right font-semibold">Qty</th>
                      {canReadRates ? (
                        <th className="px-3 py-2 text-right font-semibold">Rate / stock unit</th>
                      ) : null}
                      <th className="px-3 py-2 text-right font-semibold">Received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {[...series].reverse().map((point) => (
                      <tr key={point.id}>
                        <td className="whitespace-nowrap px-3 py-2 text-gray-600">{formatDay(point.at)}</td>
                        <td className="px-3 py-2">
                          <Link
                            href={`/admin/purchasing/orders/${point.purchaseOrderId}`}
                            className="font-mono text-gray-800 hover:underline"
                          >
                            {point.poNumber}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-800">
                          {point.orderQty} {point.orderUnit}
                        </td>
                        {canReadRates ? (
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-900">
                            {point.ratePaise == null
                              ? '—'
                              : `${formatPaise(point.ratePaise)} / ${point.stockUnit}`}
                          </td>
                        ) : null}
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-600">
                          {point.netReceivedQty} / {point.orderedQty}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
