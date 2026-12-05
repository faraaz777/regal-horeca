/** Display helpers for the admin Backups page. */

const DEFAULT_TZ = 'Asia/Kolkata';

export function formatNumber(value) {
  return Number(value || 0).toLocaleString('en-IN');
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function formatDuration(ms) {
  if (ms == null || Number.isNaN(Number(ms))) return '—';
  const total = Math.max(0, Math.round(Number(ms) / 1000));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m < 60) return s ? `${m}m ${String(s).padStart(2, '0')}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}

/** "5 hours ago" / "in 3 hours". */
export function relativeTime(value, now = Date.now()) {
  if (!value) return '—';
  const diff = new Date(value).getTime() - now;
  const abs = Math.abs(diff);
  const future = diff > 0;
  const wrap = (text) => (future ? `in ${text}` : `${text} ago`);
  if (abs < 45 * 1000) return future ? 'in a few seconds' : 'just now';
  const minutes = Math.round(abs / 60000);
  if (minutes < 60) return wrap(`${minutes} minute${minutes === 1 ? '' : 's'}`);
  const hours = Math.round(abs / 3600000);
  if (hours < 48) return wrap(`${hours} hour${hours === 1 ? '' : 's'}`);
  const days = Math.round(abs / 86400000);
  return wrap(`${days} day${days === 1 ? '' : 's'}`);
}

export function formatDateTime(value, timeZone = DEFAULT_TZ) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDateTime(value, timeZone = DEFAULT_TZ) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** 'YYYY-MM-DD' → parts for the calendar tile. Uses UTC so the date never shifts. */
export function dayParts(stamp) {
  const [y, m, d] = String(stamp).split('-').map(Number);
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return {
    day: String(d).padStart(2, '0'),
    month: date.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' }).toUpperCase(),
    weekday: date.toLocaleString('en-IN', { weekday: 'short', timeZone: 'UTC' }),
    long: date.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }),
  };
}

export function todayStamp(timeZone = DEFAULT_TZ) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
