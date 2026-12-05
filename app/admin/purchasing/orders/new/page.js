'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { ArrowLeft } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { refreshAdminData } from '@/lib/client/refreshAdminData';
import OrderActivityPanel from '@/components/admin/purchasing/OrderActivityPanel';
import OrderForm from '@/components/admin/purchasing/OrderForm';
import OrderStatusStrip from '@/components/admin/purchasing/OrderStatusStrip';
import { usePurchasingAccess } from '@/components/admin/purchasing/usePurchasingAccess';
import { PURCHASE_ORDER_STATUS } from '@/lib/shared/purchasingConstants';

/**
 * New purchase order — same document chrome as an existing draft
 * (status strip + form + Activity/Notes sidebar). Submit happens after
 * save on the order page.
 */
export default function NewPurchaseOrderPage() {
  const router = useRouter();
  const { canWriteOrders, canReadRates, loaded } = usePurchasingAccess();
  const [saving, setSaving] = useState(false);
  const [notes, setNotes] = useState('');

  async function handleSave(payload) {
    setSaving(true);
    try {
      const res = await adminJson('/api/admin/purchasing/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast.success(`${res.data.poNumber} saved as a draft`);
      refreshAdminData();
      router.push(`/admin/purchasing/orders/${res.data.id}`);
    } catch (err) {
      toast.error(err.message || 'Could not save the order');
    } finally {
      setSaving(false);
    }
  }

  if (loaded && !canWriteOrders) {
    return <p className="text-sm text-gray-600">You cannot create purchase orders.</p>;
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-500">
        <Link href="/admin/purchasing/orders" className="inline-flex items-center gap-1 hover:text-gray-900">
          <ArrowLeft size={14} /> Purchase Orders
        </Link>
        <span className="text-gray-400"> / New</span>
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-3">
        <p className="text-sm text-gray-500">Save a draft, then submit for Super Admin approval.</p>
        <OrderStatusStrip status={PURCHASE_ORDER_STATUS.DRAFT} />
      </div>

      <h1 className="text-2xl font-bold tracking-tight text-gray-900">New order</h1>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <OrderForm canReadRates={canReadRates} onSubmit={handleSave} saving={saving} notes={notes} />
        <div className="xl:sticky xl:top-2">
          <OrderActivityPanel
            entries={[]}
            notes={notes}
            onNotesChange={setNotes}
            notesEditable
          />
        </div>
      </div>
    </div>
  );
}
