/**
 * Wording and colours shared by the Deliveries screens, so the tile, the
 * table chip and the side panel always describe the same delivery the same
 * way.
 */

/** "3 days late", "Due today", "Tomorrow", "In 5 days", "No date". */
export function dueLabel(daysFromToday) {
  if (daysFromToday === null || daysFromToday === undefined) return 'No date';
  if (daysFromToday < 0) {
    const late = Math.abs(daysFromToday);
    return `${late} ${late === 1 ? 'day' : 'days'} late`;
  }
  if (daysFromToday === 0) return 'Due today';
  if (daysFromToday === 1) return 'Tomorrow';
  return `In ${daysFromToday} days`;
}

/** Uppercase chip copy for the dark operations skin ("1 DAY LATE"). */
export function dueMark(daysFromToday) {
  return dueLabel(daysFromToday).toUpperCase();
}

/** "01", "00" for metric tiles. */
export function padCount(value) {
  return String(Math.max(0, Number(value) || 0)).padStart(2, '0');
}

/** Initials from a name for the supplier avatar. */
export function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

/** ISO week number for the cadence eyebrow. */
export function isoWeek(dateKey) {
  if (!dateKey) return '';
  const date = new Date(`${dateKey}T00:00:00Z`);
  const day = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  return 1 + Math.round((date - first) / 604800000);
}

/** Long business day: "Wednesday, 2 December". */
export function longDay(dateKey) {
  if (!dateKey) return '';
  return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

export function sectionOfDays(daysFromToday) {
  if (daysFromToday === null || daysFromToday === undefined) return 'undated';
  if (daysFromToday < 0) return 'overdue';
  if (daysFromToday === 0) return 'today';
  return 'upcoming';
}

/** Whole days from the business "today" (a YYYY-MM-DD key) to another day key. */
export function daysBetween(todayKey, dateKey) {
  if (!todayKey || !dateKey) return 0;
  return Math.round((Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`)) / 86400000);
}

/** "Tue, 2 Dec" for a YYYY-MM-DD key. Read as UTC so the day never shifts. */
export function shortDay(dateKey, { weekday = true } = {}) {
  if (!dateKey) return '—';
  return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: weekday ? 'short' : undefined,
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
