'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import useSWR from 'swr';
import { X } from 'lucide-react';
import { adminJson } from '@/lib/client/adminFetch';
import { inputClass } from '@/components/admin/purchasing/format';

const fetcher = (url) => adminJson(url);

const DROPDOWN_MAX = 280;
const DROPDOWN_MIN_W = 288;

/**
 * Place the compact results menu in the viewport so a parent
 * overflow-x-auto table never clips it to a few pixels.
 */
function useFloatingRect(anchorRef, open) {
  const [rect, setRect] = useState(null);

  useLayoutEffect(() => {
    if (!open) {
      setRect(null);
      return undefined;
    }

    function update() {
      const el = anchorRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const spaceBelow = window.innerHeight - box.bottom - 8;
      const spaceAbove = box.top - 8;
      const placeAbove = spaceBelow < 160 && spaceAbove > spaceBelow;
      const maxHeight = Math.min(DROPDOWN_MAX, Math.max(120, placeAbove ? spaceAbove : spaceBelow));
      const width = Math.max(box.width, DROPDOWN_MIN_W);
      const left = Math.min(box.left, window.innerWidth - width - 8);
      setRect({
        top: placeAbove ? undefined : box.bottom + 2,
        bottom: placeAbove ? window.innerHeight - box.top + 2 : undefined,
        left: Math.max(8, left),
        width,
        maxHeight,
      });
    }

    update();
    window.addEventListener('resize', update);
    /**
     * Capture scroll on any ancestor — the admin shell scrolls the main pane,
     * not always window, and the menu is position:fixed to the viewport.
     */
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchorRef, open]);

  return rect;
}

/**
 * Item picker shared by party items, orders, and requirements.
 *
 * The search runs on the server and is debounced here so a fast typist sends
 * one request per pause, not one per key. `compact` fits an Odoo-style
 * inline table cell; its menu is portaled so overflow parents cannot clip it.
 */
export default function ProductSearchField({
  selected = null,
  onPick,
  onClear,
  disabled = false,
  compact = false,
  autoFocus = false,
}) {
  const [input, setInput] = useState('');
  const [term, setTerm] = useState('');
  const [mounted, setMounted] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(input.trim()), 250);
    return () => clearTimeout(timer);
  }, [input]);

  const { data, isLoading } = useSWR(
    term.length >= 2 ? `/api/admin/purchasing/products/search?q=${encodeURIComponent(term)}` : null,
    fetcher
  );
  const hits = data?.data || [];
  const open = term.length >= 2;
  const floating = useFloatingRect(rootRef, compact && open);

  function pick(hit) {
    onPick(hit);
    setInput('');
    setTerm('');
  }

  if (selected) {
    return (
      <div
        className={`flex items-center justify-between gap-1 ${
          compact ? 'min-w-0' : 'rounded-md border border-gray-300 bg-gray-50 px-3 py-2'
        }`}
      >
        <div className="min-w-0">
          {compact ? (
            <div className="flex min-w-0 items-baseline gap-1.5" title={selected.title}>
              <span className="shrink-0 font-mono text-[10px] text-gray-400">{selected.sku || '—'}</span>
              <span className="min-w-0 truncate text-xs font-medium text-teal-800">{selected.title}</span>
            </div>
          ) : (
            <>
              <p className="truncate text-sm font-medium text-gray-900">{selected.title}</p>
              <p className="truncate font-mono text-[11px] text-gray-500">
                {selected.sku || 'No SKU'} · {selected.stockUnit}
              </p>
            </>
          )}
        </div>
        {onClear ? (
          <button
            type="button"
            onClick={onClear}
            disabled={disabled}
            className="shrink-0 rounded p-0.5 text-gray-500 hover:bg-gray-200 hover:text-gray-900 disabled:opacity-40"
            aria-label="Change item"
          >
            <X size={compact ? 12 : 16} />
          </button>
        ) : null}
      </div>
    );
  }

  const listBody = (
    <>
      {isLoading ? (
        <li className={`text-gray-500 ${compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'}`}>
          Searching…
        </li>
      ) : null}
      {!isLoading && hits.length === 0 ? (
        <li className={`text-gray-500 ${compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'}`}>
          No matching item. Check the SKU or add the item first.
        </li>
      ) : null}
      {hits.map((hit) => (
        <li key={hit.id}>
          <button
            type="button"
            onClick={() => pick(hit)}
            className={`flex w-full items-center text-left hover:bg-gray-50 ${
              compact ? 'gap-2 px-2.5 py-1.5' : 'justify-between gap-3 px-3 py-2'
            }`}
          >
            {!compact ? (
              <span className="h-9 w-9 shrink-0 overflow-hidden rounded-md border border-gray-200 bg-gray-100">
                {hit.heroImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={hit.heroImage} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : null}
              </span>
            ) : hit.heroImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={hit.heroImage}
                alt=""
                loading="lazy"
                className="h-6 w-6 shrink-0 rounded object-cover"
              />
            ) : (
              <span className="h-6 w-6 shrink-0 rounded bg-gray-100" />
            )}
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-gray-900 ${compact ? 'text-xs' : 'text-sm'}`}>
                {hit.title}
              </span>
              <span className="block truncate font-mono text-[10px] text-gray-500">
                {hit.sku || 'No SKU'}
                {hit.brand ? ` · ${hit.brand}` : ''}
                {compact ? ` · ${hit.stockUnit}` : ''}
              </span>
            </span>
            {!compact ? (
              <span className="shrink-0 text-[11px] text-gray-500">{hit.stockUnit}</span>
            ) : null}
          </button>
        </li>
      ))}
    </>
  );

  return (
    <div ref={rootRef} className={`relative ${compact ? '' : 'space-y-2'}`}>
      <input
        className={
          compact
            ? 'w-full border-0 bg-transparent px-0 py-0 text-xs text-gray-900 outline-none placeholder:text-gray-400'
            : inputClass()
        }
        placeholder={compact ? 'Search SKU or name…' : 'Search by SKU, barcode or name'}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        aria-label="Search items"
        autoComplete="off"
        autoFocus={autoFocus}
      />

      {open && compact && mounted && floating
        ? createPortal(
            <ul
              role="listbox"
              className="z-[80] divide-y divide-gray-100 overflow-y-auto rounded border border-gray-200 bg-white shadow-xl"
              style={{
                position: 'fixed',
                top: floating.top,
                bottom: floating.bottom,
                left: floating.left,
                width: floating.width,
                maxHeight: floating.maxHeight,
              }}
            >
              {listBody}
            </ul>,
            document.body
          )
        : null}

      {open && !compact ? (
        <ul className="z-20 max-h-64 divide-y divide-gray-100 overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg">
          {listBody}
        </ul>
      ) : null}
    </div>
  );
}
