'use client';

import useSWR from 'swr';
import { Star } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { formatDay } from '@/components/admin/purchasing/format';
import { formatPaise } from '@/lib/shared/formatMoney';

const fetcher = (url) => adminJson(url);

function rate(value) {
  if (value == null) return '—';
  return formatPaise(value);
}

/**
 * Who has supplied this item and at what rate.
 *
 * Rates come only from approved orders. Parties marked as dealing in the item
 * are listed even when they have never been ordered from.
 */
export default function ItemHistoryPanel({ product, partyId = null, onUseRate, onUseTerms }) {
  const { data, isLoading } = useSWR(
    product?.id ? `/api/admin/purchasing/items/${product.id}/history` : null,
    fetcher
  );
  const panel = data?.data;
  const comparisons = panel?.comparisons || [];
  const dealers = panel?.dealers || [];
  const recent = (panel?.recent || []).slice(0, 8);

  if (!product) {
    return (
      <aside className="rounded border border-dashed border-gray-300 bg-white px-2.5 py-2 text-xs text-gray-500">
        Choose an item to see who it was bought from and at what rate.
      </aside>
    );
  }

  return (
    <aside className="space-y-2.5 rounded border border-gray-200 bg-white px-2.5 py-2">
      <div>
        <h2 className="truncate text-xs font-semibold text-gray-900" title={product.title}>
          {product.title}
        </h2>
        <p className="font-mono text-[10px] text-gray-500">
          {product.sku || 'No SKU'} · {product.stockUnit}
        </p>
      </div>

      {isLoading ? <p className="text-[11px] text-gray-500">Loading history…</p> : null}

      <section>
        <h3 className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Rates by party</h3>
        {comparisons.length === 0 && !isLoading ? (
          <p className="text-[11px] text-gray-500">No approved purchase yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {comparisons.map((row) => (
              <li key={row.partyId} className="py-1 text-[11px]">
                <div className="flex items-start justify-between gap-2">
                  <p className={`font-medium ${row.partyId === partyId ? 'text-gray-900' : 'text-gray-700'}`}>
                    {row.partyName}
                    {row.partyId === partyId ? <span className="ml-1 text-[10px] text-gray-400">this order</span> : null}
                  </p>
                  {onUseRate && row.latestRatePaise != null ? (
                    <button
                      type="button"
                      onClick={() => onUseRate(row.latestRatePaise, row)}
                      className="shrink-0 text-[10px] font-medium text-teal-800 underline-offset-2 hover:underline"
                    >
                      Use latest
                    </button>
                  ) : null}
                </div>
                <p className="mt-0.5 tabular-nums text-gray-500">
                  Latest {rate(row.latestRatePaise)} · Low {rate(row.lowestRatePaise)} · Avg {rate(row.averageRatePaise)}
                  <span className="ml-1">/ {product.stockUnit}</span>
                </p>
                <p className="text-[10px] text-gray-400">
                  {row.orders} order{row.orders === 1 ? '' : 's'} · {formatDay(row.lastOrderedAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Deals in this item</h3>
        {dealers.length === 0 && !isLoading ? (
          <p className="text-[11px] text-gray-500">No party is marked for this item yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {dealers.map((row) => (
              <li key={row.linkId} className="flex items-start justify-between gap-2 py-1 text-[11px]">
                <div className="min-w-0">
                  <p className="font-medium text-gray-800">
                    {row.isPreferred ? <Star size={10} className="mr-1 inline fill-amber-400 text-amber-500" /> : null}
                    {row.partyName}
                  </p>
                  <p className="text-gray-500">
                    {row.orderUnit}
                    {row.unitsPerOrderUnit > 1 ? ` = ${row.unitsPerOrderUnit} ${product.stockUnit}` : ''}
                    {row.minOrderQty ? ` · min ${row.minOrderQty}` : ''}
                    {row.leadTimeDays ? ` · ${row.leadTimeDays} days` : ''}
                  </p>
                </div>
                {onUseTerms ? (
                  <button
                    type="button"
                    onClick={() => onUseTerms(row)}
                    className="shrink-0 text-[10px] font-medium text-teal-800 underline-offset-2 hover:underline"
                  >
                    Use
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {recent.length > 0 ? (
        <section>
          <h3 className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Recent orders</h3>
          <ul className="space-y-1 text-[11px] text-gray-600">
            {recent.map((row) => (
              <li key={row.id} className="flex justify-between gap-2 tabular-nums">
                <span className="truncate">
                  {row.poNumber} · {row.partyName}
                </span>
                <span className="shrink-0">
                  {row.orderQty} {row.orderUnit}
                  {row.ratePerStockUnitPaise != null ? ` · ${formatPaise(row.ratePerStockUnitPaise)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </aside>
  );
}
