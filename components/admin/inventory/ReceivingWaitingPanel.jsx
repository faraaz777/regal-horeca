'use client';

import { useRef, useState } from 'react';
import useSWR from 'swr';
import toast from 'react-hot-toast';
import { Package } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import LocationCascadePicker from '@/components/admin/inventory/movement/LocationCascadePicker';
import AllocateFloorRackGrid from '@/components/admin/inventory/allocate/AllocateFloorRackGrid';
import { buildLocationCodePath } from '@/components/admin/inventory/allocate/allocateHelpers';

const fetcher = (url) => adminJson(url);

const PAGE_SIZE = 50;

function requestId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `put-${Date.now()}`;
}

function placedQty(placements) {
  return placements.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
}

/**
 * Purchase goods that were received and are waiting for a rack.
 *
 * Putting them on racks is what adds them to inventory, so this sits next to
 * Add to inventory. Partial put-away is normal: place some now, the rest stays
 * on the list. The rack total is the quantity, so there is no separate
 * quantity field to disagree with it.
 *
 * Racks must be in the order's branch; the server checks again.
 */
export default function ReceivingWaitingPanel() {
  const { data, mutate } = useSWR(`/api/admin/inventory/receiving?limit=${PAGE_SIZE}`, fetcher, {
    revalidateOnFocus: true,
  });
  const [openId, setOpenId] = useState(null);
  const [placements, setPlacements] = useState([]);
  const [posting, setPosting] = useState(false);
  const ids = useRef({});

  const rows = data?.data || [];
  const total = data?.meta?.total ?? rows.length;
  if (!rows.length) return null;

  function open(row) {
    setOpenId(openId === row.lineId ? null : row.lineId);
    setPlacements([]);
  }

  function onRackQty(rack, floor, next, ctx) {
    setPlacements((prev) => {
      const locationId = String(rack._id);
      const kept = prev.filter((item) => item.locationId !== locationId);
      if (next > 0) {
        kept.push({
          locationId,
          qty: next,
          branchId: String(ctx?.branchId || ''),
          label: buildLocationCodePath(ctx?.branchCode, floor, rack) || rack.code || 'Rack',
        });
      }
      return kept;
    });
  }

  async function post(row) {
    const qty = placedQty(placements);
    if (qty < 1) {
      toast.error('Choose a rack and a quantity');
      return;
    }
    if (qty > row.waitingQty) {
      toast.error(`Only ${row.waitingQty} ${row.stockUnit} are waiting.`);
      return;
    }
    if (placements.some((item) => item.branchId && row.branchId && item.branchId !== row.branchId)) {
      toast.error(`Place it at ${row.branchName || 'the receiving branch'}.`);
      return;
    }
    if (!ids.current[row.lineId]) ids.current[row.lineId] = requestId();
    setPosting(true);
    try {
      await adminJson('/api/admin/inventory/receiving/put-away', {
        method: 'POST',
        body: JSON.stringify({
          clientRequestId: ids.current[row.lineId],
          lineId: row.lineId,
          placements: placements.map((item) => ({ locationId: item.locationId, qty: item.qty })),
        }),
      });
      ids.current[row.lineId] = null;
      toast.success(`${qty} ${row.stockUnit} of ${row.productTitle} put on racks`);
      refreshAdminData();
      setOpenId(null);
      setPlacements([]);
      await mutate();
    } catch (error) {
      toast.error(error.message || 'Could not put the goods away');
    } finally {
      setPosting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-gray-900">Waiting for a rack</h2>
        <p className="text-xs text-gray-600">
          {total} {total === 1 ? 'item' : 'items'} received from purchase orders. They count as stock only after you put them on a rack.
        </p>
      </div>

      <ul className="mt-3 divide-y divide-amber-100 rounded-xl border border-amber-100 bg-white">
        {rows.map((row) => {
          const isOpen = openId === row.lineId;
          const placed = placedQty(placements);
          const map = new Map(placements.map((item) => [item.locationId, item.qty]));
          return (
            <li key={row.lineId} className="p-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md border border-gray-200 bg-gray-100">
                  {row.image ? (
                    <img src={row.image} alt="" width={48} height={48} loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-gray-300">
                      <Package size={20} />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-900">{row.productTitle}</p>
                  <p className="text-xs text-gray-500">
                    {row.sku ? `SKU ${row.sku} · ` : ''}
                    {row.poNumber}
                    {row.partyName ? ` · ${row.partyName}` : ''}
                    {row.branchName ? ` · ${row.branchName}` : ''}
                  </p>
                </div>
                <p className="text-sm font-semibold tabular-nums text-gray-900">
                  {row.waitingQty} {row.stockUnit}
                </p>
                <button
                  type="button"
                  onClick={() => open(row)}
                  className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  {isOpen ? 'Close' : 'Put on racks'}
                </button>
              </div>

              {isOpen ? (
                <div className="mt-3 space-y-3">
                  {placements.length > 0 ? (
                    <ul className="space-y-1 text-sm text-gray-700">
                      {placements.map((item) => (
                        <li key={item.locationId} className="flex justify-between gap-3 tabular-nums">
                          <span>{item.label}</span>
                          <span>{item.qty} {row.stockUnit}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <LocationCascadePicker
                    accent="emerald"
                    swrKeyPrefix={`putaway-${row.lineId}`}
                    defaultBranchId={row.branchId || undefined}
                    renderFloorRacks={(floor, ctx) => (
                      <AllocateFloorRackGrid
                        floor={floor}
                        branchId={ctx?.branchId || row.branchId}
                        branchCode={ctx?.branchCode || ''}
                        branchName={row.branchName}
                        allocatedByRackId={map}
                        remaining={Math.max(0, row.waitingQty - placed)}
                        stockUnit={row.stockUnit}
                        disabled={false}
                        onQtyChange={(rack, floorNode, next, info) => onRackQty(rack, floorNode, next, info)}
                        swrKeyPrefix={`putaway-${row.lineId}`}
                      />
                    )}
                  />
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-gray-600 tabular-nums">
                      Placing {placed} of {row.waitingQty} {row.stockUnit}
                      {placed > 0 && placed < row.waitingQty ? `. ${row.waitingQty - placed} will stay on this list.` : ''}
                    </p>
                    <button
                      type="button"
                      disabled={posting || placed < 1}
                      onClick={() => post(row)}
                      className="rounded-md bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
                    >
                      {posting ? 'Saving…' : 'Add to inventory'}
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {total > rows.length ? (
        <p className="mt-2 text-xs text-gray-500">Showing the oldest {rows.length}. Put some away to see the rest.</p>
      ) : null}
    </section>
  );
}
