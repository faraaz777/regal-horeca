'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import toast from 'react-hot-toast';
import { Plus, Trash2 } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import SidePanel from '@/components/admin/purchasing/SidePanel';
import PartyForm from '@/components/admin/purchasing/PartyForm';
import ProductSearchField from '@/components/admin/purchasing/ProductSearchField';
import ItemHistoryPanel from '@/components/admin/purchasing/ItemHistoryPanel';
import { inputClass } from '@/components/admin/purchasing/format';
import { formatPaise } from '@/lib/shared/formatMoney';
import { STOCK_UNITS } from '@/lib/shared/inventoryConstants';
import { describeOrderLine, rupeesToPaise, stockQtyFromOrder } from '@/lib/shared/purchaseMath';
import { MAX_UNITS_PER_ORDER_UNIT, PURCHASE_ORDER_STATUS } from '@/lib/shared/purchasingConstants';

const fetcher = (url) => adminJson(url);

const cellInput =
  'w-full min-w-0 border-0 bg-transparent px-0 py-0 text-xs text-gray-900 outline-none focus:ring-0';
/** Dense PO fields — shorter than shared purchasing inputs so the document fits more on screen. */
const fieldInput = inputClass('!rounded !px-2 !py-1 !text-xs');
/** Odoo-style row: label left, control right. */
const fieldRow = 'grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-2';
const denseLabel = 'text-[11px] font-medium text-gray-500';

function localDatePlus(days) {
  const date = new Date();
  date.setDate(date.getDate() + (Number(days) || 0));
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function paiseToRupees(paise) {
  if (paise == null) return '';
  return (Number(paise) / 100).toFixed(2);
}

function emptyDraft() {
  return {
    product: null,
    orderUnit: 'Pcs',
    unitsPerOrderUnit: '1',
    orderQty: '',
    rateRupees: '',
    editingKey: null,
  };
}

function lineFromOrder(line) {
  return {
    key: line.id,
    id: line.id,
    productId: line.productId,
    title: line.productTitle,
    sku: line.sku,
    stockUnit: line.stockUnit,
    gstPercent: line.gstPercent || 0,
    orderUnit: line.orderUnit,
    unitsPerOrderUnit: line.unitsPerOrderUnit,
    orderQty: line.orderQty,
    rateRupees: paiseToRupees(line.ratePerOrderUnitPaise),
  };
}

function lineAmountPaise(line) {
  const rate = rupeesToPaise(line.rateRupees);
  if (rate === null) return null;
  return rate * Number(line.orderQty || 0);
}

/**
 * Draft and revise form — Odoo-style document.
 *
 * One expected delivery on the order (not per item). That date is synced onto
 * every line so Deliveries / overdue / reschedule keep working. Products table
 * is inline; Enter commits and opens the next blank row. Notes live in the
 * right sidebar (Activity | Notes) and are passed in from the page.
 */
export default function OrderForm({
  order = null,
  canReadRates = true,
  onSubmit,
  saving = false,
  notes = '',
}) {
  const [party, setParty] = useState(
    order?.partyId ? { id: order.partyId, name: order.partyName, code: order.partyCode, phone: order.partyPhone } : null
  );
  const [partyQuery, setPartyQuery] = useState('');
  const [partyTerm, setPartyTerm] = useState('');
  const [addingParty, setAddingParty] = useState(false);
  const [branchId, setBranchId] = useState(order?.branchId || '');
  const [isUrgent, setIsUrgent] = useState(Boolean(order?.isUrgent));
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(order?.expectedDeliveryDate || '');
  const [lines, setLines] = useState(() => (order?.lines || []).map(lineFromOrder));
  const [draft, setDraft] = useState(emptyDraft);
  /** Inline draft row stays open for continuous keyboard entry (Odoo "Add a product"). */
  const [composerOpen, setComposerOpen] = useState(() => !(order?.lines || []).length);
  const [error, setError] = useState('');
  const prefilledFor = useRef(null);
  const qtyRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => setPartyTerm(partyQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [partyQuery]);

  const { data: partyData } = useSWR(
    partyTerm.length >= 1 ? `/api/admin/parties?q=${encodeURIComponent(partyTerm)}&limit=8&status=active` : null,
    fetcher
  );
  const partyHits = partyData?.data || [];

  const { data: locationData } = useSWR('/api/admin/inventory/locations', fetcher);
  const branches = (locationData?.locations || []).filter((loc) => loc.level === 'branch');

  const { data: historyData } = useSWR(
    draft.product?.id ? `/api/admin/purchasing/items/${draft.product.id}/history` : null,
    fetcher
  );

  const pack = Number(draft.unitsPerOrderUnit);
  const qty = Number(draft.orderQty);
  const ratePaise = rupeesToPaise(draft.rateRupees);
  const draftAmount =
    draft.product && ratePaise !== null && Number.isInteger(qty) && qty > 0 ? ratePaise * qty : null;
  const hint =
    draft.product && ratePaise !== null
      ? describeOrderLine({
          orderQty: qty,
          orderUnit: draft.orderUnit,
          unitsPerOrderUnit: pack,
          stockUnit: draft.product.stockUnit,
          ratePerOrderUnitPaise: ratePaise,
        })
      : '';

  /**
   * The last approved line for this party sets the pack and the rate.
   * If this party has never supplied the item, the "deals in" mark does.
   */
  useEffect(() => {
    if (!draft.product || draft.editingKey || !historyData) return;
    if (prefilledFor.current === draft.product.id) return;
    prefilledFor.current = draft.product.id;

    const recent = historyData.data?.recent || [];
    const dealers = historyData.data?.dealers || [];
    const last = party ? recent.find((row) => row.partyId === party.id) : null;
    const marked = dealers.find((row) => row.partyId === party?.id) || dealers.find((row) => row.isPreferred);
    const source = last || marked;
    if (!source) return;

    setDraft((prev) => {
      if (!prev.product || prev.product.id !== draft.product.id || prev.editingKey) return prev;
      const units = source.unitsPerOrderUnit || 1;
      const rateFromLast = last?.ratePerStockUnitPaise;
      return {
        ...prev,
        orderUnit: source.orderUnit || prev.orderUnit,
        unitsPerOrderUnit: String(units),
        rateRupees:
          prev.rateRupees || (rateFromLast == null ? '' : paiseToRupees(rateFromLast * units)),
      };
    });
    if (marked?.leadTimeDays) {
      setExpectedDeliveryDate((prev) => prev || localDatePlus(marked.leadTimeDays));
    }
    requestAnimationFrame(() => qtyRef.current?.focus());
  }, [historyData, draft.product, draft.editingKey, party]);

  const dealer = useMemo(() => {
    const dealers = historyData?.data?.dealers || [];
    return dealers.find((row) => row.partyId === party?.id && row.orderUnit === draft.orderUnit) || null;
  }, [historyData, party, draft.orderUnit]);

  const belowMinimum = dealer && Number.isInteger(qty) && qty > 0 && qty < dealer.minOrderQty;

  const orderTotalPaise = useMemo(() => {
    let sum = 0;
    let any = false;
    for (const line of lines) {
      const amount = lineAmountPaise(line);
      if (amount == null) continue;
      any = true;
      sum += amount;
    }
    if (draftAmount != null && !draft.editingKey) {
      any = true;
      sum += draftAmount;
    }
    return any ? sum : null;
  }, [lines, draftAmount, draft.editingKey]);

  function setDraftField(key, value) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function pickProduct(product) {
    prefilledFor.current = null;
    setDraft((prev) => ({ ...prev, product, editingKey: prev.editingKey }));
  }

  function useTerms(row) {
    setDraft((prev) => ({
      ...prev,
      orderUnit: row.orderUnit || prev.orderUnit,
      unitsPerOrderUnit: String(row.unitsPerOrderUnit || 1),
    }));
    if (row.leadTimeDays) {
      setExpectedDeliveryDate((prev) => prev || localDatePlus(row.leadTimeDays));
    }
  }

  function useRate(paisePerStock, comparison) {
    const units = Number(draft.unitsPerOrderUnit) || 1;
    setDraft((prev) => ({
      ...prev,
      rateRupees: paiseToRupees(paisePerStock * units),
    }));
    if (!party && comparison?.partyId) {
      setParty({ id: comparison.partyId, name: comparison.partyName, code: '', phone: '' });
    }
  }

  function validateDraft() {
    if (!draft.product) return 'Choose an item.';
    if (!Number.isInteger(qty) || qty < 1) return 'Quantity must be a whole number.';
    if (!Number.isInteger(pack) || pack < 1 || pack > MAX_UNITS_PER_ORDER_UNIT) {
      return 'Stock units per order unit must be a whole number.';
    }
    if (stockQtyFromOrder(qty, pack) === null) return 'That quantity is too large to receive.';
    if (ratePaise === null) return 'Enter a rate in rupees.';
    const duplicate = lines.some(
      (line) => line.productId === draft.product.id && line.key !== draft.editingKey
    );
    if (duplicate) return 'This item is already on the order. Change its quantity instead.';
    return '';
  }

  /**
   * Commit the inline row. After a new product, keep the draft open so the
   * next search can start immediately (fewer clicks than reopening Add).
   */
  function addLine({ keepOpen = true } = {}) {
    const message = validateDraft();
    setError(message);
    if (message) return false;
    const next = {
      key: draft.editingKey || `new-${draft.product.id}-${Date.now()}`,
      id: lines.find((line) => line.key === draft.editingKey)?.id,
      productId: draft.product.id,
      title: draft.product.title,
      sku: draft.product.sku,
      stockUnit: draft.product.stockUnit,
      gstPercent: draft.product.gstPercent || 0,
      orderUnit: draft.orderUnit,
      unitsPerOrderUnit: pack,
      orderQty: qty,
      rateRupees: (ratePaise / 100).toFixed(2),
    };
    setLines((prev) => {
      if (!draft.editingKey) return [...prev, next];
      return prev.map((line) => (line.key === draft.editingKey ? next : line));
    });
    setDraft(emptyDraft());
    setError('');
    setComposerOpen(keepOpen);
    return true;
  }

  function editLine(line) {
    setComposerOpen(true);
    setDraft({
      product: {
        id: line.productId,
        title: line.title,
        sku: line.sku,
        stockUnit: line.stockUnit,
        gstPercent: line.gstPercent,
      },
      orderUnit: line.orderUnit,
      unitsPerOrderUnit: String(line.unitsPerOrderUnit),
      orderQty: String(line.orderQty),
      rateRupees: String(line.rateRupees),
      editingKey: line.key,
    });
    requestAnimationFrame(() => qtyRef.current?.focus());
  }

  function closeComposer() {
    setDraft(emptyDraft());
    setError('');
    setComposerOpen(false);
  }

  function onDraftKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (draft.editingKey || draft.product) closeComposer();
      else setComposerOpen(false);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      addLine({ keepOpen: !draft.editingKey });
    }
  }

  function buildCommittedLines() {
    if (!(composerOpen && (draft.product || draft.editingKey))) return lines;
    const message = validateDraft();
    if (message) {
      setError(message);
      return null;
    }
    const next = {
      key: draft.editingKey || `new-${draft.product.id}-${Date.now()}`,
      id: lines.find((line) => line.key === draft.editingKey)?.id,
      productId: draft.product.id,
      title: draft.product.title,
      sku: draft.product.sku,
      stockUnit: draft.product.stockUnit,
      gstPercent: draft.product.gstPercent || 0,
      orderUnit: draft.orderUnit,
      unitsPerOrderUnit: pack,
      orderQty: qty,
      rateRupees: (ratePaise / 100).toFixed(2),
    };
    if (draft.editingKey) {
      return lines.map((line) => (line.key === draft.editingKey ? next : line));
    }
    return [...lines, next];
  }

  function handleSave(event) {
    event.preventDefault();
    if (!party) {
      setError('Choose the party this order is for.');
      return;
    }
    const committed = buildCommittedLines();
    if (committed === null) return;
    if (!committed.length) {
      setError('Add at least one product.');
      return;
    }
    setLines(committed);
    setDraft(emptyDraft());
    setComposerOpen(false);
    setError('');
    onSubmit({
      partyId: party.id,
      branchId: branchId || null,
      notes: notes.trim(),
      isUrgent,
      expectedDeliveryDate: expectedDeliveryDate || null,
      lines: committed.map((line) => ({
        ...(line.id ? { id: line.id } : {}),
        productId: line.productId,
        orderUnit: line.orderUnit,
        unitsPerOrderUnit: Number(line.unitsPerOrderUnit),
        orderQty: Number(line.orderQty),
        rateRupees: Number(line.rateRupees),
      })),
    });
  }

  const needsReapproval =
    order?.status === PURCHASE_ORDER_STATUS.APPROVED || order?.status === PURCHASE_ORDER_STATUS.PLACED;

  const showComposer = composerOpen || Boolean(draft.editingKey);
  const showHistory = Boolean(draft.product);
  const visibleLines = lines.filter((line) => line.key !== draft.editingKey);

  return (
    <form onSubmit={handleSave} className="space-y-2">
      <section className="rounded border border-gray-200 bg-white px-2.5 py-2">
        <div className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className={fieldRow}>
              <p className={denseLabel}>Vendor</p>
              {party ? (
                <div className="flex min-w-0 items-center justify-between gap-2 border-b border-gray-200 py-0.5">
                  <span className="truncate text-xs font-medium text-teal-800" title={party.name}>
                    {party.name}
                    {party.code ? <span className="ml-1 font-mono text-[10px] font-normal text-gray-400">{party.code}</span> : null}
                  </span>
                  <button type="button" onClick={() => setParty(null)} className="shrink-0 text-[10px] text-gray-500 hover:text-gray-900">
                    Change
                  </button>
                </div>
              ) : (
                <div className="min-w-0 space-y-1">
                  <input
                    className={fieldInput}
                    placeholder="Search parties"
                    value={partyQuery}
                    onChange={(event) => setPartyQuery(event.target.value)}
                    aria-label="Search parties"
                  />
                  {partyTerm ? (
                    <ul className="max-h-32 overflow-y-auto rounded border border-gray-200">
                      {partyHits.length === 0 ? (
                        <li className="px-2 py-1 text-[11px] text-gray-500">No matching party.</li>
                      ) : null}
                      {partyHits.map((hit) => (
                        <li key={hit.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setParty(hit);
                              setPartyQuery('');
                              setPartyTerm('');
                            }}
                            className="block w-full px-2 py-1 text-left text-xs hover:bg-gray-50"
                          >
                            {hit.name}
                            <span className="ml-1 font-mono text-[10px] text-gray-500">{hit.code}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setAddingParty(true)}
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-gray-600 hover:text-black"
                  >
                    <Plus size={11} /> Add party
                  </button>
                </div>
              )}
            </div>
            <div className={fieldRow}>
              <span className={denseLabel}>Priority</span>
              <label className="flex items-center gap-1.5 text-xs text-gray-700">
                <input
                  type="checkbox"
                  checked={isUrgent}
                  onChange={(event) => setIsUrgent(event.target.checked)}
                  className="h-3 w-3 rounded border-gray-300"
                />
                <span className="font-medium text-gray-900">Urgent</span>
                <span className="text-[10px] text-gray-400">first for Super Admin</span>
              </label>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className={fieldRow}>
              <label className={denseLabel} htmlFor="order-branch">
                Receive into
              </label>
              <select
                id="order-branch"
                className={fieldInput}
                value={branchId}
                onChange={(event) => setBranchId(event.target.value)}
              >
                <option value="">Choose a branch</option>
                {branches.map((branch) => (
                  <option key={String(branch._id)} value={String(branch._id)}>
                    {branch.name || branch.code}
                  </option>
                ))}
              </select>
            </div>
            <div className={fieldRow}>
              <label className={denseLabel} htmlFor="order-expected">
                Expected
              </label>
              <input
                id="order-expected"
                type="date"
                className={fieldInput}
                value={expectedDeliveryDate}
                onChange={(event) => setExpectedDeliveryDate(event.target.value)}
                title="One date for the whole order. Partial arrivals stay open until received, rescheduled, or short-closed."
              />
            </div>
          </div>
        </div>
      </section>

      <div className="overflow-visible rounded border border-gray-200 bg-white">
        <div className="flex items-center border-b border-gray-100 px-1.5">
          <span className="border-b-2 border-violet-700 px-2 py-1 text-xs font-semibold text-violet-800">
            Products
          </span>
        </div>

        <div className="overflow-x-auto">
          {/*
            Balanced row: Product keeps ~36% for the name, Unit/Pack/Qty sit
            as a tight group after it (middle, slightly right of product), a
            flexible gutter, then Rate/Amount pinned on the right.
            Inline col widths — Tailwind utilities are unreliable on <col>.
          */}
          <table className="w-full table-fixed text-xs">
            <colgroup>
              <col style={{ width: '1.5rem' }} />
              <col style={{ width: '36%' }} />
              <col style={{ width: '4.5rem' }} />
              <col style={{ width: '3.5rem' }} />
              <col style={{ width: '3.75rem' }} />
              <col />
              <col style={{ width: '5.5rem' }} />
              <col style={{ width: '6rem' }} />
              <col style={{ width: '1.75rem' }} />
            </colgroup>
            <thead className="border-b border-gray-100 bg-gray-50 text-left text-[10px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-1 py-1 font-semibold">#</th>
                <th className="px-1.5 py-1 font-semibold">Product</th>
                <th className="border-l border-gray-200 px-1 py-1 font-semibold">Unit</th>
                <th className="px-1 py-1 text-right font-semibold">Pack</th>
                <th className="px-1 py-1 text-right font-semibold">Qty</th>
                <th aria-hidden="true" />
                <th className="px-1 py-1 text-right font-semibold">Rate</th>
                <th className="px-1 py-1 text-right font-semibold">Amount</th>
                <th className="px-0.5 py-1" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {visibleLines.map((line, index) => {
                const amount = lineAmountPaise(line);
                return (
                  <tr
                    key={line.key}
                    className="cursor-pointer hover:bg-gray-50"
                    onClick={() => editLine(line)}
                  >
                    <td className="px-1 py-1 tabular-nums text-gray-400">{index + 1}</td>
                    <td className="min-w-0 overflow-hidden px-1.5 py-1">
                      <div className="flex min-w-0 items-baseline gap-1.5" title={line.title}>
                        <span className="shrink-0 font-mono text-[10px] text-gray-400">
                          {line.sku || '—'}
                        </span>
                        <span className="min-w-0 truncate font-medium text-teal-800">{line.title}</span>
                      </div>
                    </td>
                    <td className="border-l border-gray-100 px-1 py-1 text-gray-700">{line.orderUnit}</td>
                    <td className="px-1 py-1 text-right tabular-nums text-gray-700">{line.unitsPerOrderUnit}</td>
                    <td className="px-1 py-1 text-right tabular-nums font-medium text-gray-900">{line.orderQty}</td>
                    <td aria-hidden="true" />
                    <td className="px-1 py-1 text-right tabular-nums">
                      {canReadRates && line.rateRupees !== ''
                        ? formatPaise(Math.round(Number(line.rateRupees) * 100))
                        : '—'}
                    </td>
                    <td className="px-1 py-1 text-right tabular-nums font-medium">
                      {canReadRates && amount != null ? formatPaise(amount) : '—'}
                    </td>
                    <td className="px-0.5 py-1 text-right">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setLines((prev) => {
                            const next = prev.filter((row) => row.key !== line.key);
                            if (next.length === 0) setComposerOpen(true);
                            return next;
                          });
                        }}
                        className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                        aria-label="Remove item"
                      >
                        <Trash2 size={12} />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {showComposer ? (
                <tr className="bg-violet-50/40">
                  <td className="px-1 py-0.5 tabular-nums text-gray-400">{visibleLines.length + 1}</td>
                  <td className="relative min-w-0 overflow-hidden px-1.5 py-0.5">
                    <ProductSearchField
                      compact
                      autoFocus={!draft.product && !draft.editingKey}
                      selected={draft.product}
                      onPick={pickProduct}
                      onClear={() => {
                        prefilledFor.current = null;
                        setDraft((prev) => ({ ...emptyDraft(), editingKey: prev.editingKey }));
                      }}
                    />
                  </td>
                  <td className="border-l border-gray-100 px-1 py-0.5">
                    <select
                      className={cellInput}
                      value={draft.orderUnit}
                      onChange={(event) => setDraftField('orderUnit', event.target.value)}
                      onKeyDown={onDraftKeyDown}
                      aria-label="Order unit"
                    >
                      {STOCK_UNITS.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-1 py-0.5">
                    <input
                      type="number"
                      min={1}
                      className={`${cellInput} text-right tabular-nums`}
                      value={draft.unitsPerOrderUnit}
                      onChange={(event) => setDraftField('unitsPerOrderUnit', event.target.value)}
                      onKeyDown={onDraftKeyDown}
                      aria-label="Units per order unit"
                    />
                  </td>
                  <td className="px-1 py-0.5">
                    <input
                      ref={qtyRef}
                      type="number"
                      min={1}
                      className={`${cellInput} text-right tabular-nums font-medium`}
                      value={draft.orderQty}
                      onChange={(event) => setDraftField('orderQty', event.target.value)}
                      onKeyDown={onDraftKeyDown}
                      aria-label="Quantity"
                    />
                  </td>
                  <td aria-hidden="true" />
                  <td className="px-1 py-0.5">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className={`${cellInput} text-right tabular-nums`}
                      value={draft.rateRupees}
                      disabled={!canReadRates}
                      onChange={(event) => setDraftField('rateRupees', event.target.value)}
                      onKeyDown={onDraftKeyDown}
                      aria-label="Rate"
                    />
                  </td>
                  <td className="px-1 py-0.5 text-right tabular-nums text-gray-700">
                    {canReadRates && draftAmount != null ? formatPaise(draftAmount) : '—'}
                  </td>
                  <td className="px-0.5 py-0.5 text-right">
                    {(draft.editingKey || draft.product || visibleLines.length > 0) && (
                      <button
                        type="button"
                        onClick={closeComposer}
                        className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                        aria-label="Cancel line"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-2 py-1">
          <div className="flex flex-wrap items-center gap-2.5">
            {!showComposer ? (
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="inline-flex items-center gap-0.5 text-xs font-medium text-teal-800 hover:text-teal-950"
              >
                <Plus size={12} /> Add a product
              </button>
            ) : (
              <button
                type="button"
                onClick={() => addLine({ keepOpen: true })}
                className="text-xs font-medium text-teal-800 hover:text-teal-950"
              >
                {draft.editingKey ? 'Update line' : 'Confirm line'}
              </button>
            )}
            {hint ? <span className="text-[10px] text-gray-500">{hint}</span> : null}
            {belowMinimum ? (
              <span className="text-[10px] text-amber-800">
                Min usually {dealer.minOrderQty} {dealer.orderUnit}
              </span>
            ) : null}
          </div>
          {canReadRates && orderTotalPaise != null ? (
            <p className="text-xs font-semibold tabular-nums text-gray-900">
              Total {formatPaise(orderTotalPaise)}
            </p>
          ) : null}
        </div>
      </div>

      {showHistory ? (
        <ItemHistoryPanel
          product={draft.product}
          partyId={party?.id || null}
          onUseRate={canReadRates ? useRate : null}
          onUseTerms={useTerms}
        />
      ) : null}

      {needsReapproval ? (
        <p className="text-[11px] text-amber-800">
          Already approved or placed. Changing party, branch, quantity, unit, or rate sends it back for approval.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="rounded bg-violet-700 px-3 py-1 text-xs font-medium text-white hover:bg-violet-800 disabled:opacity-50"
        >
          {saving ? 'Saving…' : order ? 'Save order' : 'Save draft'}
        </button>
      </div>

      {addingParty ? (
        <SidePanel title="New party" subtitle="You can add contacts after saving." onClose={() => setAddingParty(false)}>
          <PartyForm
            submitLabel="Create and use"
            onCancel={() => setAddingParty(false)}
            onSubmit={async (payload) => {
              try {
                const res = await adminJson('/api/admin/parties', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                setParty({ id: res.data.id, name: res.data.name, code: res.data.code, phone: res.data.phone });
                setAddingParty(false);
                refreshAdminData();
                toast.success(`Party ${res.data.code} created`);
              } catch (err) {
                toast.error(err.message || 'Could not create the party');
              }
            }}
          />
        </SidePanel>
      ) : null}
    </form>
  );
}
