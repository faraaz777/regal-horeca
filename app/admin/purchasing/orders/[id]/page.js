'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import { liveRecord } from '@/lib/hooks/useSWRConfig';
import toast from 'react-hot-toast';
import { ArrowLeft, Printer } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import OrderActivityPanel from '@/components/admin/purchasing/OrderActivityPanel';
import OrderForm from '@/components/admin/purchasing/OrderForm';
import OrderLineActions from '@/components/admin/purchasing/OrderLineActions';
import OrderReceiptList from '@/components/admin/purchasing/OrderReceiptList';
import OrderStatusStrip, { OrderReceiptBadge } from '@/components/admin/purchasing/OrderStatusStrip';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { formatDay, inputClass, LABEL_CLASS } from '@/components/admin/purchasing/format';
import { formatPaise } from '@/lib/shared/formatMoney';
import { purchaseOrderShareText, whatsAppUrl } from '@/lib/shared/purchaseShare';
import { PURCHASE_ORDER_STATUS, RECEIVABLE_ORDER_STATUSES } from '@/lib/shared/purchasingConstants';

const fetcher = (url) => adminJson(url);

const EDITABLE = new Set([
  PURCHASE_ORDER_STATUS.DRAFT,
  PURCHASE_ORDER_STATUS.SUBMITTED,
  PURCHASE_ORDER_STATUS.APPROVED,
  PURCHASE_ORDER_STATUS.PLACED,
]);

/** Primary CTA — violet like the mock Submit button, on Regal's light shell. */
const btnPrimary =
  'inline-flex items-center justify-center rounded bg-violet-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-violet-800 disabled:opacity-50';
const btnSecondary =
  'inline-flex items-center gap-1 rounded border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50';
const btnDanger =
  'inline-flex items-center justify-center rounded border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50';

/**
 * Purchase order document — layout follows the Odoo-style mock:
 * action bar + teal status strip, main form, Products table, Activity sidebar.
 * Uses Regal fields and permissions only (no fake menus or codes).
 */
export default function PurchaseOrderPage({ params }) {
  const { id } = params;
  const {
    canReadOrders,
    canWriteOrders,
    canApproveOrders,
    canWriteReceipts,
    canWriteReturns,
    canManageDeliveries,
    canReadRates,
  } = usePurchasingAccess();
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState('');
  const [ask, setAsk] = useState(null);
  const [notes, setNotes] = useState('');

  const { data, error, mutate, isLoading } = useSWR(
    canReadOrders ? `/api/admin/purchasing/orders/${id}` : null,
    fetcher,
    liveRecord
  );
  const { data: timelineData, mutate: mutateTimeline } = useSWR(
    canReadOrders ? `/api/admin/purchasing/orders/${id}/timeline` : null,
    fetcher
  );

  const order = data?.data;
  useEffect(() => {
    if (order) setNotes(order.notes || '');
  }, [order?.id, order?.notes]);

  const editable =
    Boolean(order) &&
    canWriteOrders &&
    EDITABLE.has(order.status) &&
    Number(order.acceptedStockQty) === 0;

  const canReceive =
    canWriteReceipts &&
    order &&
    RECEIVABLE_ORDER_STATUSES.includes(order.status) &&
    order.lines.some((line) => line.expectedQty > 0);

  async function save(payload) {
    setSaving(true);
    try {
      const res = await adminJson(`/api/admin/purchasing/orders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await mutate({ success: true, data: res.data }, { revalidate: false });
      refreshAdminData();
      const sentBack =
        order.status === PURCHASE_ORDER_STATUS.APPROVED &&
        res.data.status === PURCHASE_ORDER_STATUS.SUBMITTED;
      toast.success(sentBack ? 'Saved. This order needs approval again.' : 'Order saved');
      mutateTimeline();
    } catch (err) {
      toast.error(err.message || 'Could not save the order');
    } finally {
      setSaving(false);
    }
  }

  async function act(action, extra = {}) {
    setSaving(true);
    try {
      const res = await adminJson(`/api/admin/purchasing/orders/${id}/actions`, {
        method: 'POST',
        body: JSON.stringify({ action, ...extra }),
      });
      await mutate({ success: true, data: res.data }, { revalidate: false });
      refreshAdminData();
      toast.success(
        action === 'place'
          ? 'Order placed with the supplier'
          : action === 'submit'
            ? 'Submitted for approval'
            : 'Order cancelled'
      );
      setAsk(null);
      setReason('');
      mutateTimeline();
    } catch (err) {
      toast.error(err.message || 'Could not update the order');
    } finally {
      setSaving(false);
    }
  }

  function share() {
    const text = purchaseOrderShareText(
      {
        poNumber: order.poNumber,
        partyName: order.partyName,
        totalPaise: order.totalPaise,
        lines: order.lines.map((line) => ({
          productTitle: line.productTitle,
          orderQty: line.orderQty,
          orderUnit: line.orderUnit,
          ratePerOrderUnitPaise: line.ratePerOrderUnitPaise,
        })),
      },
      { includeRates: canReadRates }
    );
    window.open(whatsAppUrl(order.partyPhone, text), '_blank', 'noopener,noreferrer');
  }

  if (!canReadOrders) return <p className="text-sm text-gray-600">You do not have access to purchase orders.</p>;
  if (error) {
    return (
      <div className="space-y-3">
        <BackLink />
        <p className="text-sm text-red-600">{error.message || 'Could not load this order.'}</p>
      </div>
    );
  }
  if (!order || isLoading) return <p className="text-sm text-gray-500">Loading…</p>;

  return (
    <div className="space-y-2">
      <BackLink poNumber={order.poNumber} />

      {/* Action bar + status strip (mock top row) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {canReceive ? (
            <Link href={`/admin/purchasing/orders/${id}/receive`} className={btnPrimary}>
              Receive
            </Link>
          ) : null}
          {order.status === PURCHASE_ORDER_STATUS.DRAFT && canWriteOrders ? (
            <button type="button" disabled={saving} onClick={() => act('submit')} className={btnPrimary}>
              Submit for approval
            </button>
          ) : null}
          {order.status === PURCHASE_ORDER_STATUS.APPROVED && canWriteOrders ? (
            <button type="button" disabled={saving} onClick={() => act('place')} className={btnPrimary}>
              Place with supplier
            </button>
          ) : null}
          <Link href={`/admin/purchasing/orders/${id}/print`} className={btnSecondary}>
            <Printer size={12} /> Print
          </Link>
          <button type="button" onClick={share} className={btnSecondary}>
            WhatsApp
          </button>
          {editable ? (
            <button type="button" onClick={() => setAsk('cancel')} className={btnDanger}>
              Cancel
            </button>
          ) : null}
        </div>
        <OrderStatusStrip status={order.status} />
      </div>

      <div className="grid items-start gap-2.5 xl:grid-cols-[minmax(0,1fr)_240px]">
        <div className="min-w-0 space-y-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="text-lg font-bold tracking-tight text-gray-900">{order.poNumber}</h1>
              {order.isUrgent ? (
                <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">Urgent</span>
              ) : null}
              <OrderReceiptBadge order={order} />
            </div>
            <p className="mt-0.5 text-[11px] text-gray-500">
              Created {formatDay(order.createdAt)}
              {order.createdBy ? ` by ${order.createdBy}` : ''}
              {order.approvedBy ? ` · Approved by ${order.approvedBy}` : ''}
              {order.placedBy ? ` · Placed by ${order.placedBy}` : ''}
            </p>
          </div>

          {order.sendBackComment && order.status === PURCHASE_ORDER_STATUS.DRAFT ? (
            <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
              Sent back{order.sendBackBy ? ` by ${order.sendBackBy}` : ''}: {order.sendBackComment}
            </p>
          ) : null}
          {order.status === PURCHASE_ORDER_STATUS.SUBMITTED && order.approvedAt ? (
            <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
              Changed after approval. It is not placed until Super Admin approves it again.
            </p>
          ) : null}
          {order.status === PURCHASE_ORDER_STATUS.SUBMITTED && canApproveOrders ? (
            <p className="rounded border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs text-gray-700">
              Approve or send back from{' '}
              <Link href="/admin/notifications" className="font-medium text-gray-900 underline">
                Notifications
              </Link>
              .
            </p>
          ) : null}
          {order.status === PURCHASE_ORDER_STATUS.APPROVED ? (
            <p className="rounded border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs text-teal-950">
              Approved{order.approvedBy ? ` by ${order.approvedBy}` : ''}. Place it once the supplier has been told.
            </p>
          ) : null}
          {order.status === PURCHASE_ORDER_STATUS.CANCELLED ? (
            <p className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-900">
              Cancelled{order.cancelledBy ? ` by ${order.cancelledBy}` : ''}: {order.cancelReason}
            </p>
          ) : null}

          {ask === 'cancel' ? (
            <div className="max-w-lg space-y-2 rounded-lg border border-gray-200 bg-white p-4">
              <label className={LABEL_CLASS} htmlFor="cancel-reason">
                Why this order is cancelled
              </label>
              <textarea
                id="cancel-reason"
                rows={3}
                className={inputClass()}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => act('cancel', { reason })}
                  className="rounded-md bg-red-700 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                >
                  Cancel order
                </button>
                <button type="button" onClick={() => setAsk(null)} className="text-sm text-gray-500">
                  Close
                </button>
              </div>
            </div>
          ) : null}

          {editable ? (
            <OrderForm
              order={order}
              canReadRates={canReadRates}
              onSubmit={save}
              saving={saving}
              notes={notes}
            />
          ) : (
            <ReadonlyDocument order={order} canReadRates={canReadRates} />
          )}

          {canWriteReceipts ? (
            <OrderLineActions
              order={order}
              canReturn={canWriteReturns}
              canReschedule={canManageDeliveries}
              onChanged={() => {
                mutate();
                mutateTimeline();
              }}
            />
          ) : null}

          <OrderReceiptList orderId={id} enabled={canReadOrders} />
        </div>

        <div className="xl:sticky xl:top-2">
          <OrderActivityPanel
            entries={timelineData?.data || []}
            notes={notes}
            onNotesChange={setNotes}
            notesEditable={editable}
          />
        </div>
      </div>
    </div>
  );
}

function BackLink({ poNumber }) {
  return (
    <p className="text-xs text-gray-500">
      <Link href="/admin/purchasing/orders" className="inline-flex items-center gap-1 hover:text-gray-900">
        <ArrowLeft size={12} /> Purchase Orders
      </Link>
      {poNumber ? <span className="text-gray-400"> / {poNumber}</span> : null}
    </p>
  );
}

function QtyBar({ received, expected }) {
  const total = Number(received) + Number(expected);
  const pct = total > 0 ? Math.min(100, Math.round((Number(received) / total) * 100)) : 0;
  return (
    <div className="ml-auto mt-0.5 h-1 w-14 overflow-hidden rounded-full bg-gray-100">
      <div className="h-full bg-teal-700" style={{ width: `${pct}%` }} />
    </div>
  );
}

function ReadonlyDocument({ order, canReadRates }) {
  return (
    <div className="space-y-2">
      <section className="rounded border border-gray-200 bg-white px-2.5 py-2">
        <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-3">
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-x-2">
            <p className="text-[11px] font-medium text-gray-500">Vendor</p>
            <div className="min-w-0">
              <Link href={`/admin/parties/${order.partyId}`} className="text-xs font-medium text-teal-800 hover:underline">
                {order.partyName}
              </Link>
              {order.partyGstin ? <p className="text-[10px] text-gray-500">{order.partyGstin}</p> : null}
            </div>
          </div>
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-x-2">
            <p className="text-[11px] font-medium text-gray-500">Receive into</p>
            <p className="text-xs text-gray-900">{order.branchName || '—'}</p>
          </div>
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-x-2">
            <p className="text-[11px] font-medium text-gray-500">Expected</p>
            <p className="text-xs text-gray-900">{order.expectedDeliveryDate || '—'}</p>
          </div>
        </div>
      </section>

      <div className="overflow-hidden rounded border border-gray-200 bg-white">
        <div className="flex items-center border-b border-gray-100 px-1.5">
          <span className="border-b-2 border-violet-700 px-2 py-1 text-xs font-semibold text-violet-800">Products</span>
        </div>
        <table className="min-w-full text-xs">
          <thead className="border-b border-gray-100 bg-gray-50 text-left text-[10px] uppercase tracking-wide text-gray-500">
            <tr>
              <th className="w-7 px-1.5 py-1 font-semibold">#</th>
              <th className="px-1.5 py-1 font-semibold">Product</th>
              <th className="px-1.5 py-1 text-right font-semibold">Qty</th>
              <th className="px-1.5 py-1 text-right font-semibold">Received</th>
              <th className="px-1.5 py-1 text-right font-semibold">Still due</th>
              {canReadRates ? <th className="px-1.5 py-1 text-right font-semibold">Amount</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {order.lines.map((line, index) => (
              <tr key={line.id}>
                <td className="px-1.5 py-1 tabular-nums text-gray-400">{index + 1}</td>
                <td className="min-w-0 px-1.5 py-1">
                  <p className="truncate font-medium text-teal-800" title={line.productTitle}>
                    {line.productTitle}
                    <span className="ml-1.5 font-mono text-[10px] font-normal text-gray-400">
                      {line.sku || 'No SKU'}
                    </span>
                  </p>
                  {line.waitingQty > 0 ? (
                    <p className="text-[10px] font-medium text-amber-700">
                      {line.waitingQty} waiting for a rack
                    </p>
                  ) : null}
                </td>
                <td className="px-1.5 py-1 text-right tabular-nums text-gray-800">
                  {line.orderQty} {line.orderUnit}
                </td>
                <td className="px-1.5 py-1 text-right tabular-nums text-gray-800">
                  {line.netReceivedQty} {line.stockUnit}
                  <QtyBar received={line.netReceivedQty} expected={line.expectedQty} />
                </td>
                <td className="px-1.5 py-1 text-right tabular-nums text-gray-800">
                  {line.expectedQty} {line.stockUnit}
                </td>
                {canReadRates ? (
                  <td className="px-1.5 py-1 text-right tabular-nums font-medium text-gray-900">
                    {line.totalPaise == null ? '—' : formatPaise(line.totalPaise)}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        {canReadRates && order.totalPaise != null ? (
          <p className="border-t border-gray-100 px-2.5 py-1.5 text-right text-[13px] font-semibold tabular-nums text-gray-900">
            Total {formatPaise(order.totalPaise)}
          </p>
        ) : null}
      </div>
    </div>
  );
}
