'use client';

import { useState } from 'react';
import { formatDay } from '@/components/admin/purchasing/format';

/** One or two letters for the avatar chip — first + last word when available. */
function initials(name) {
  const parts = String(name || 'S')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0].slice(0, 1)}${parts[parts.length - 1].slice(0, 1)}`.toUpperCase();
}

/** Stable soft palette so the same person keeps the same chip colour. */
const AVATAR_TONES = [
  'bg-teal-700 text-white',
  'bg-sky-700 text-white',
  'bg-violet-700 text-white',
  'bg-amber-700 text-white',
  'bg-slate-600 text-white',
  'bg-rose-700 text-white',
];

function avatarTone(name) {
  const text = String(name || '');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash += text.charCodeAt(i);
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

/**
 * Right-hand chatter: Activity (timeline) | Notes (order.notes field).
 * Notes are the same PO notes as before — moved here from the form header.
 * Role is hidden; date sits next to the actor name. Initials chip mirrors
 * Odoo-style chatter without extra chrome.
 */
export default function OrderActivityPanel({
  entries = [],
  notes = '',
  onNotesChange,
  notesEditable = false,
}) {
  const [tab, setTab] = useState('activity');

  return (
    <aside className="flex h-full min-h-[16rem] flex-col rounded-md border border-gray-200 bg-white">
      <div className="flex items-center gap-0.5 border-b border-gray-100 px-1.5">
        <button
          type="button"
          onClick={() => setTab('activity')}
          className={`border-b-2 px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide ${
            tab === 'activity'
              ? 'border-violet-700 text-violet-800'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Activity
        </button>
        <button
          type="button"
          onClick={() => setTab('notes')}
          className={`border-b-2 px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide ${
            tab === 'notes'
              ? 'border-violet-700 text-violet-800'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Notes
        </button>
      </div>

      {tab === 'notes' ? (
        <div className="flex flex-1 flex-col p-2.5">
          {notesEditable ? (
            <>
              <label className="sr-only" htmlFor="order-sidebar-notes">
                Order notes
              </label>
              <textarea
                id="order-sidebar-notes"
                rows={10}
                className="min-h-[10rem] w-full flex-1 resize-y rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-[13px] text-gray-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/10"
                value={notes}
                onChange={(event) => onNotesChange?.(event.target.value)}
                placeholder="Notes for this order…"
              />
              <p className="mt-1.5 text-[10px] text-gray-500">Saved with Save draft / Save order.</p>
            </>
          ) : notes.trim() ? (
            <p className="whitespace-pre-wrap text-[13px] text-gray-800">{notes}</p>
          ) : (
            <p className="text-[13px] text-gray-500">No notes on this order.</p>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2.5">
          {entries.length === 0 ? (
            <p className="text-[13px] text-gray-500">No activity yet.</p>
          ) : (
            <ol>
              {entries.map((entry, index) => {
                const name = entry.actorName || 'System';
                const isLast = index === entries.length - 1;
                return (
                  <li key={entry.id} className="flex gap-2">
                    {/* Avatar + rail: line runs under the chip to the next entry. */}
                    <div className="flex w-7 shrink-0 flex-col items-center self-stretch">
                      <span
                        className={`relative z-[1] flex h-7 w-7 shrink-0 items-center justify-center rounded text-[11px] font-semibold ${avatarTone(name)}`}
                        aria-hidden="true"
                      >
                        {initials(name)}
                      </span>
                      {!isLast ? (
                        <span className="mt-1 w-px flex-1 bg-gray-200" aria-hidden="true" />
                      ) : null}
                    </div>
                    <div className={`min-w-0 flex-1 ${isLast ? 'pb-0' : 'pb-3'}`}>
                      <p className="text-[13px] leading-snug text-gray-900">
                        <span className="font-medium">{name}</span>
                        {entry.at ? (
                          <span className="text-[11px] font-normal text-gray-400"> · {formatDay(entry.at)}</span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[13px] leading-snug text-gray-700">{entry.label}</p>
                      {entry.comment ? (
                        <p className="mt-0.5 text-xs leading-snug text-gray-500">{entry.comment}</p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </aside>
  );
}
