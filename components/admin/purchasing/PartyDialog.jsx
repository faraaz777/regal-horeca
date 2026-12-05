'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';

/**
 * Centred dialog for the party card form.
 *
 * A party is edited as one card (identity, contact lines, address), which
 * needs more width than the side panel gives. The panel stays in use for the
 * narrower item forms.
 *
 * The children own their scrolling: the card header and footer stay fixed
 * while the middle scrolls, so Save is always reachable on a short screen.
 */
export default function PartyDialog({ label, onClose, children }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onClose}
        className="absolute inset-0 bg-black/40"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 rounded-md p-1.5 text-gray-400 hover:bg-gray-200/60 hover:text-gray-900"
        >
          <X size={18} />
        </button>
        {children}
      </div>
    </div>
  );
}
