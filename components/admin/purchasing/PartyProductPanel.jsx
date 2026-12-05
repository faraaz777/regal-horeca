'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { adminJson } from '@/lib/client/adminFetch';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import SidePanel from '@/components/admin/purchasing/SidePanel';
import ProductSearchField from '@/components/admin/purchasing/ProductSearchField';
import { inputClass, LABEL_CLASS } from '@/components/admin/purchasing/format';
import { STOCK_UNITS } from '@/lib/shared/inventoryConstants';
import { MAX_UNITS_PER_ORDER_UNIT } from '@/lib/shared/purchasingConstants';

/**
 * Terms this party offers for one item: the unit it sells in, the minimum it
 * will take, and how long delivery takes.
 *
 * Quantities here are in the supplier's order unit. Receiving always counts in
 * the item's stock unit, which is why `unitsPerOrderUnit` is asked for.
 */
export default function PartyProductPanel({ partyId, link = null, onClose, onSaved }) {
  const [product, setProduct] = useState(
    link ? { id: link.productId, title: link.productTitle, sku: link.productSku, stockUnit: link.stockUnit } : null
  );
  const [form, setForm] = useState({
    orderUnit: link?.orderUnit || 'Pcs',
    unitsPerOrderUnit: String(link?.unitsPerOrderUnit ?? 1),
    supplierItemCode: link?.supplierItemCode || '',
    minOrderQty: String(link?.minOrderQty ?? 0),
    leadTimeDays: String(link?.leadTimeDays ?? 0),
    isPreferred: Boolean(link?.isPreferred),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const packSize = Number(form.unitsPerOrderUnit);
  const stockUnit = product?.stockUnit || 'Pcs';

  function validate() {
    if (!product && !link) return 'Choose an item first.';
    if (!Number.isInteger(packSize) || packSize < 1 || packSize > MAX_UNITS_PER_ORDER_UNIT) {
      return `Stock units per order unit must be a whole number from 1 to ${MAX_UNITS_PER_ORDER_UNIT.toLocaleString('en-IN')}.`;
    }
    if (!Number.isInteger(Number(form.minOrderQty)) || Number(form.minOrderQty) < 0) {
      return 'Minimum order must be a whole number.';
    }
    const lead = Number(form.leadTimeDays);
    if (!Number.isInteger(lead) || lead < 0 || lead > 365) return 'Lead time must be between 0 and 365 days.';
    return '';
  }

  async function handleSave(event) {
    event.preventDefault();
    const message = validate();
    setError(message);
    if (message) return;

    const body = {
      orderUnit: form.orderUnit,
      unitsPerOrderUnit: packSize,
      supplierItemCode: form.supplierItemCode.trim(),
      minOrderQty: Number(form.minOrderQty),
      leadTimeDays: Number(form.leadTimeDays),
      isPreferred: form.isPreferred,
    };

    setSaving(true);
    try {
      const url = link
        ? `/api/admin/parties/${partyId}/products/${link.id}`
        : `/api/admin/parties/${partyId}/products`;
      const payload = link ? body : { ...body, productId: product.id };
      const res = await adminJson(url, {
        method: link ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      toast.success(link ? 'Item terms saved' : 'Item added');
      refreshAdminData();
      onSaved(res.data);
    } catch (err) {
      setError(err.message || 'Could not save the item.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SidePanel
      title={link ? 'Edit item terms' : 'Add item'}
      subtitle="How this party sells the item to you"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="party-product-form"
            disabled={saving}
            className="rounded-md bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save item'}
          </button>
        </div>
      }
    >
      <form id="party-product-form" onSubmit={handleSave} className="space-y-5">
        <div>
          <p className={LABEL_CLASS}>Item</p>
          {link ? (
            <p className="text-sm text-gray-900">
              {product.title}
              <span className="ml-2 font-mono text-[11px] text-gray-500">{product.sku || 'No SKU'}</span>
            </p>
          ) : (
            <ProductSearchField selected={product} onPick={setProduct} onClear={() => setProduct(null)} />
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLASS} htmlFor="pp-unit">Sold in</label>
            <select id="pp-unit" className={inputClass()} value={form.orderUnit} onChange={set('orderUnit')}>
              {STOCK_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="pp-pack">
              {form.orderUnit} = stock units
            </label>
            <input
              id="pp-pack"
              type="number"
              min={1}
              inputMode="numeric"
              className={inputClass('tabular-nums')}
              value={form.unitsPerOrderUnit}
              onChange={set('unitsPerOrderUnit')}
            />
            <p className="mt-1 text-[11px] text-gray-500">
              {packSize === 1 ? `Ordered in ${stockUnit}.` : `1 ${form.orderUnit} = ${packSize} ${stockUnit}.`}
            </p>
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS} htmlFor="pp-code">Supplier item code</label>
          <input
            id="pp-code"
            className={inputClass('font-mono')}
            value={form.supplierItemCode}
            onChange={set('supplierItemCode')}
            maxLength={60}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLASS} htmlFor="pp-min">Minimum order ({form.orderUnit})</label>
            <input
              id="pp-min"
              type="number"
              min={0}
              className={inputClass('tabular-nums')}
              value={form.minOrderQty}
              onChange={set('minOrderQty')}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="pp-lead">Lead time (days)</label>
            <input
              id="pp-lead"
              type="number"
              min={0}
              max={365}
              className={inputClass('tabular-nums')}
              value={form.leadTimeDays}
              onChange={set('leadTimeDays')}
            />
            <p className="mt-1 text-[11px] text-gray-500">Used to suggest the expected delivery date.</p>
          </div>
        </div>

        <label className="flex items-start gap-2 rounded-md border border-gray-200 p-3 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={form.isPreferred}
            onChange={set('isPreferred')}
            className="mt-0.5 h-4 w-4 rounded border-gray-300"
          />
          <span>
            <span className="font-medium text-gray-900">Preferred party for this item</span>
            <span className="block text-xs text-gray-500">
              Listed first and used by default when starting an order. Setting this clears the mark on any other party.
            </span>
          </span>
        </label>

        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      </form>
    </SidePanel>
  );
}
