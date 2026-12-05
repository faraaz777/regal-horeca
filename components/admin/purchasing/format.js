/**
 * Display helpers for the purchasing screens. Dates are shown in the
 * business's locale; storage stays ISO UTC.
 */
export function formatDay(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * "3 days ago" style age for task rows. A task list is read for how long
 * something has waited, so an exact date is less useful than the age.
 */
export function timeAgo(value, now = Date.now()) {
  if (!value) return '';
  const minutes = Math.max(0, Math.round((now - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export function inputClass(extra = '') {
  return `w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-black/10 disabled:bg-gray-50 ${extra}`;
}

export const LABEL_CLASS = 'block text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1';
