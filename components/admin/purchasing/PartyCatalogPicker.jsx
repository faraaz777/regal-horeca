'use client';

import { Package, X } from 'lucide-react';
import ProductSearchField from '@/components/admin/purchasing/ProductSearchField';

/**
 * Catalog section of the new-party dialog.
 *
 * Picks existing products only, as a name and a picture. Supplier terms such
 * as pack size, minimum order, and lead time are left at their defaults here
 * and edited later on the party's Products tab, so creating a party stays
 * quick. The picker is the same search used for orders, so it finds any live
 * product by SKU, barcode, or name.
 */
export default function PartyCatalogPicker({ items, onChange }) {
  function handlePick(hit) {
    if (items.some((item) => item.id === hit.id)) return;
    onChange([...items, { id: hit.id, title: hit.title, sku: hit.sku, heroImage: hit.heroImage }]);
  }

  function handleRemove(id) {
    onChange(items.filter((item) => item.id !== id));
  }

  return (
    <div
      className="space-y-3"
      // The picker lives inside the party form. Enter in the search box
      // would otherwise submit the whole form and create the party early.
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.preventDefault();
      }}
    >
      <p className="text-xs text-gray-400">
        Items this party supplies. You can add more later on the Products tab.
      </p>
      <ProductSearchField onPick={handlePick} />

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 rounded-lg border border-dashed border-gray-200 px-4 py-6 text-center">
          <Package size={18} className="text-gray-300" aria-hidden="true" />
          <p className="text-xs text-gray-500">No items added yet.</p>
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 px-2.5 py-2">
              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-md border border-gray-200 bg-gray-50">
                {item.heroImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.heroImage} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-gray-300">
                    <Package size={15} />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-gray-900">{item.title}</p>
                <p className="truncate font-mono text-[11px] text-gray-400">{item.sku || 'No SKU'}</p>
              </div>
              <button
                type="button"
                onClick={() => handleRemove(item.id)}
                className="shrink-0 rounded-md p-1 text-gray-300 hover:bg-gray-100 hover:text-red-600"
                aria-label={`Remove ${item.title}`}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
