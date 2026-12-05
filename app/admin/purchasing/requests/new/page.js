'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import toast from 'react-hot-toast';
import { ArrowLeft } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import ProductSearchField from '@/components/admin/purchasing/ProductSearchField';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { inputClass, LABEL_CLASS, formatDay } from '@/components/admin/purchasing/format';
import { ROLE_LABELS } from '@/lib/shared/roles';
import { DEMAND_STATUS_LABELS } from '@/lib/shared/purchasingConstants';

const fetcher = (url) => adminJson(url);

/**
 * Raise a request. A catalog item shows what is on hand, on order, and
 * already asked for. Saving anyway does not merge those requests; the
 * earlier people are told.
 */
export default function NewPurchaseRequestPage() {
  const router = useRouter();
  const { canCreateDemands, loaded } = usePurchasingAccess();
  const [catalog, setCatalog] = useState(true);
  const [product, setProduct] = useState(null);
  const [productTitle, setProductTitle] = useState('');
  const [brand, setBrand] = useState('');
  const [departmentName, setDepartmentName] = useState('');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const { data: contextData } = useSWR(
    catalog && product?.id ? `/api/admin/purchasing/demands/context?productId=${product.id}` : null,
    fetcher
  );
  const context = contextData?.data;

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const saved = await adminJson('/api/admin/purchasing/demands', {
        method: 'POST',
        body: JSON.stringify({
          productId: catalog ? product?.id || null : null,
          productTitle: catalog ? '' : productTitle.trim(),
          brand: catalog ? '' : brand.trim(),
          departmentName: catalog ? '' : departmentName.trim(),
          qty: Number(qty),
          reason: reason.trim(),
        }),
      });
      toast.success(`${saved.data.demandNumber} raised`);
      refreshAdminData();
      router.push(`/admin/purchasing/requests/${saved.data.id}`);
    } catch (error) {
      toast.error(error?.message || 'Could not save the request');
      setSaving(false);
    }
  }

  if (loaded && !canCreateDemands) {
    return <p className="text-sm text-gray-600">You do not have access to raise a purchase request.</p>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/admin/purchasing/requests" className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
        <ArrowLeft size={14} />
        Requests
      </Link>
      <div>
        <h1 className="text-2xl font-bold text-gray-900">New request</h1>
        <p className="mt-1 text-sm text-gray-500">Ask purchasing to buy a quantity. This does not place an order.</p>
      </div>

      <form onSubmit={submit} className="space-y-4 rounded-lg border border-gray-200 bg-white p-4">
        <div className="flex rounded-md border border-gray-300 p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => setCatalog(true)}
            className={`flex-1 rounded px-3 py-1.5 ${catalog ? 'bg-black text-white' : 'text-gray-600'}`}
          >
            In the catalog
          </button>
          <button
            type="button"
            onClick={() => setCatalog(false)}
            className={`flex-1 rounded px-3 py-1.5 ${!catalog ? 'bg-black text-white' : 'text-gray-600'}`}
          >
            Not in the catalog yet
          </button>
        </div>

        {catalog ? (
          <div>
            <label className={LABEL_CLASS}>Item</label>
            <ProductSearchField selected={product} onPick={setProduct} onClear={() => setProduct(null)} />
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS}>Item name</label>
              <input className={inputClass()} value={productTitle} onChange={(event) => setProductTitle(event.target.value)} required />
            </div>
            <div>
              <label className={LABEL_CLASS}>Brand</label>
              <input className={inputClass()} value={brand} onChange={(event) => setBrand(event.target.value)} />
            </div>
            <div>
              <label className={LABEL_CLASS}>Department</label>
              <input className={inputClass()} value={departmentName} onChange={(event) => setDepartmentName(event.target.value)} />
            </div>
          </div>
        )}

        {context ? (
          <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm">
            <div className="flex gap-6 tabular-nums">
              <p><span className="text-gray-500">On hand </span><span className="font-medium text-gray-900">{context.onHand}</span></p>
              <p><span className="text-gray-500">On order </span><span className="font-medium text-gray-900">{context.onOrder}</span></p>
            </div>
            {context.requests?.length ? (
              <div className="mt-3">
                <p className="text-xs text-gray-600">
                  Already requested. Saving still creates a separate request and tells the people who asked before.
                </p>
                <ul className="mt-2 space-y-1">
                  {context.requests.map((row) => (
                    <li key={row.id} className="flex justify-between gap-3 text-xs text-gray-700">
                      <span>
                        {row.demandNumber} · {row.requesterName || 'Someone'}
                        {row.requesterRole ? ` (${ROLE_LABELS[row.requesterRole] || row.requesterRole})` : ''}
                      </span>
                      <span className="tabular-nums">
                        {row.qty} {row.stockUnit} · {DEMAND_STATUS_LABELS[row.status] || row.status} · {formatDay(row.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-2 text-xs text-gray-500">No other open request for this item.</p>
            )}
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={LABEL_CLASS}>Quantity{product?.stockUnit ? ` (${product.stockUnit})` : ''}</label>
            <input
              className={inputClass()}
              type="number"
              min={1}
              step={1}
              value={qty}
              onChange={(event) => setQty(event.target.value)}
              required
            />
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL_CLASS}>Why</label>
            <textarea className={inputClass('min-h-[5rem]')} value={reason} onChange={(event) => setReason(event.target.value)} required />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving || (catalog && !product)}
          className="rounded-md bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-40"
        >
          {saving ? 'Saving…' : 'Raise request'}
        </button>
      </form>
    </div>
  );
}
