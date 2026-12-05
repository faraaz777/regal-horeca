/**
 * Purchase order arithmetic.
 *
 * One place for the numbers the order screen, the approval rules, and later
 * the receiving screen all have to agree on. No database access.
 *
 * Money is integer paise. Quantities are whole numbers. The buyer types a
 * rate per order unit (a carton, a dozen); stock and receiving count the
 * product's stock unit, so a pack size converts between them.
 */

import { formatPaise } from './formatMoney.js';
import { RECEIVABLE_ORDER_STATUSES } from './purchasingConstants.js';

export const MAX_ORDER_QTY = 1_000_000;
/** ₹10,00,000 per order unit. Above this is a typing error, not a price. */
export const MAX_RATE_PAISE = 100_000_000;
export const MAX_RATE_RUPEES = MAX_RATE_PAISE / 100;

/**
 * Statuses that mean the supplier was actually told. Approval is only the
 * budget decision, so an approved order is not on the way and is not a rate
 * we paid. `orderedAt` is set when the order is placed.
 */
export const PLACED_ORDER_STATUSES = ['placed', 'partially_received', 'closed'];

/**
 * Rupees from a form to paise. `10.15 * 100` is not an integer in floating
 * point, so this rounds to the nearest paise rather than truncating.
 * Returns null when the value is not a usable rate.
 */
export function rupeesToPaise(rupees) {
  const n = Number(rupees);
  if (!Number.isFinite(n) || n < 0) return null;
  const paise = Math.round((n + Number.EPSILON) * 100);
  if (paise > MAX_RATE_PAISE) return null;
  return paise;
}

/**
 * Stock-unit quantity for a line. Both inputs are whole numbers: a fractional
 * carton is not an order this system can receive into integer stock.
 */
export function stockQtyFromOrder(orderQty, unitsPerOrderUnit) {
  const qty = Number(orderQty);
  const pack = Number(unitsPerOrderUnit);
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_ORDER_QTY) return null;
  if (!Number.isInteger(pack) || pack < 1) return null;
  const stockQty = qty * pack;
  if (stockQty > MAX_ORDER_QTY) return null;
  return stockQty;
}

/**
 * Comparison rate. The amount of the line is always order qty times the rate
 * the buyer typed; this figure is only for "who was cheaper per piece".
 * Rounded to the nearest paise.
 */
export function ratePerStockUnitPaise(ratePerOrderUnitPaise, unitsPerOrderUnit) {
  const rate = Number(ratePerOrderUnitPaise);
  const pack = Number(unitsPerOrderUnit);
  if (!Number.isInteger(rate) || rate < 0 || !Number.isInteger(pack) || pack < 1) return null;
  return Math.round(rate / pack);
}

/**
 * GST is rounded per line to the nearest paise, then summed. Rounding on the
 * order total instead would make a one-line order disagree with its own line.
 */
export function lineAmounts({ orderQty, ratePerOrderUnitPaise, gstPercent = 0 }) {
  const qty = Number(orderQty);
  const rate = Number(ratePerOrderUnitPaise);
  const gst = Number(gstPercent);
  if (!Number.isInteger(qty) || qty < 1 || !Number.isInteger(rate) || rate < 0) return null;
  if (!Number.isFinite(gst) || gst < 0 || gst > 100) return null;

  const taxablePaise = qty * rate;
  const gstPaise = Math.round((taxablePaise * gst) / 100);
  return {
    taxablePaise,
    gstPaise,
    totalPaise: taxablePaise + gstPaise,
  };
}

/**
 * Still expected, in stock units.
 *
 * Received goods reduce it. A return that asks for a replacement increases it
 * again, which is why a partly received order stays open. Short-close is the
 * explicit "this quantity is not coming".
 *
 * Rejected pieces are recorded on the line and do not change this number:
 * damaged goods were not accepted, and they are not a decision that the rest
 * will not come.
 */
export function stillExpected({
  orderedQty = 0,
  acceptedQty = 0,
  replacementQty = 0,
  shortClosedQty = 0,
} = {}) {
  return (
    Number(orderedQty || 0) -
    Number(acceptedQty || 0) +
    Number(replacementQty || 0) -
    Number(shortClosedQty || 0)
  );
}

/** A lowered order quantity must still cover what has already been received. */
export function orderQtyCoversReceipts(quantities) {
  return stillExpected(quantities) >= 0;
}

/**
 * A line is open when its order can still take goods and the line is owed some.
 *
 * Placed counts. A placed order that has received nothing yet is the one the
 * delivery calendar, the overdue list, and the reorder "on order" figure most
 * need to see. Approved does not count: the supplier has not been told yet.
 */
export function isLineOpen(orderStatus, quantities) {
  return RECEIVABLE_ORDER_STATUSES.includes(orderStatus) && stillExpected(quantities) > 0;
}

/**
 * What the business holds from a line right now.
 *
 * `acceptedQty` is a running total of everything ever accepted. A return does
 * not reduce it, because the receipt must stay what it was and the return is
 * its own record. Showing accepted alone makes "3 received, 2 returned" read as
 * a complete delivery, so screens show this net figure instead.
 */
export function netReceivedQty({ acceptedQty = 0, returnedQty = 0 } = {}) {
  return Math.max(0, Number(acceptedQty || 0) - Number(returnedQty || 0));
}

/**
 * Goods that came in through a receipt and are still on the receiving floor,
 * not yet put on a rack. Stock does not include them: inventory stock changes
 * only when someone puts the goods on a rack.
 *
 * `takenQty` missing (null/undefined) means the line was received before the
 * split existed. Those receipts posted stock directly, so nothing waits.
 * Treating a missing field as zero taken would put every old receipt back on
 * the waiting list and stock it a second time.
 */
export function waitingQty({ acceptedQty = 0, returnedQty = 0, takenQty = null } = {}) {
  if (takenQty === null || takenQty === undefined) return 0;
  return Math.max(0, Number(acceptedQty || 0) - Number(returnedQty || 0) - Number(takenQty || 0));
}

/**
 * Quantity currently on racks because of this line (put away, or received
 * straight onto racks before the split), net of goods sent back from a rack.
 * A purchase return from a rack is limited to this figure.
 */
export function heldOnRacksQty({ acceptedQty = 0, returnedQty = 0, takenQty = null } = {}) {
  if (takenQty === null || takenQty === undefined) {
    return Math.max(0, Number(acceptedQty || 0) - Number(returnedQty || 0));
  }
  return Math.max(0, Number(takenQty || 0));
}

/**
 * One line of plain words about returns and short-closes, for the order page.
 *
 * The replacement answer comes from `replacementQty` (set only by returns that
 * expect a replacement) and from what the line still expects, so it stays true
 * after the replacement arrives or is short-closed. Empty when nothing was
 * returned or closed.
 */
export function returnNote({ returnedQty = 0, replacementQty = 0, expectedQty = 0, shortClosedQty = 0 } = {}) {
  const returned = Number(returnedQty || 0);
  const replacement = Number(replacementQty || 0);
  const expected = Number(expectedQty || 0);
  const shortClosed = Number(shortClosedQty || 0);
  const parts = [];

  if (returned > 0) {
    parts.push(`${returned} returned`);
    if (replacement === 0) {
      parts.push('no replacement');
    } else {
      if (expected > 0) {
        parts.push(replacement >= returned ? 'replacement expected' : `replacement expected for ${replacement}`);
      }
      if (replacement < returned) parts.push(`${returned - replacement} without replacement`);
    }
  }
  if (shortClosed > 0) parts.push(`${shortClosed} short-closed`);
  return parts.join(' · ');
}

/**
 * Requirement status from the quantities, not from a stored workflow step.
 *
 * Review states (open, on hold, rejected) stick while nothing is covered.
 * Coverage and receipts override them: partly ordered, ordered, then received.
 * Releasing the cover, with nothing left on an order, returns it to approved.
 */
export function demandStatus({ status = 'approved', qty = 0, allocatedQty = 0, receivedQty = 0 } = {}) {
  const requested = Math.max(0, Number(qty) || 0);
  const allocated = Math.max(0, Number(allocatedQty) || 0);
  const received = Math.max(0, Number(receivedQty) || 0);
  if (status === 'rejected') return 'rejected';
  if (status === 'on_hold' && allocated === 0 && received === 0) return 'on_hold';
  if (requested > 0 && received >= requested) return 'received';
  if (requested > 0 && allocated >= requested) return 'ordered';
  if (allocated > 0 || received > 0) return 'partly_ordered';
  if (status === 'open') return 'open';
  return 'approved';
}

function copyAllocations(allocations) {
  return (allocations || []).map((row) => ({
    demandId: String(row.demandId),
    qty: Number(row.qty) || 0,
    receivedQty: Number(row.receivedQty) || 0,
    demandNumber: row.demandNumber || '',
  }));
}

/**
 * Goods accepted on a line fill its requirement covers in order.
 * Quantity above the covers is extra the buyer ordered and is left unapplied.
 */
export function applyAcceptance(allocations, acceptedQty) {
  let left = Math.max(0, Number(acceptedQty) || 0);
  const next = copyAllocations(allocations);
  const deltas = [];
  for (const row of next) {
    if (left <= 0) break;
    const room = row.qty - row.receivedQty;
    if (room <= 0) continue;
    const take = Math.min(room, left);
    row.receivedQty += take;
    left -= take;
    deltas.push({ demandId: row.demandId, received: take, released: 0 });
  }
  return { allocations: next, deltas, unapplied: left };
}

/** Short-close frees cover that has not been received. Received goods stay covered. */
export function releaseUnreceived(allocations, qty) {
  let left = Math.max(0, Number(qty) || 0);
  const next = copyAllocations(allocations);
  const deltas = [];
  for (const row of next) {
    if (left <= 0) break;
    const room = row.qty - row.receivedQty;
    if (room <= 0) continue;
    const take = Math.min(room, left);
    row.qty -= take;
    left -= take;
    deltas.push({ demandId: row.demandId, received: 0, released: take });
  }
  return { allocations: next.filter((row) => row.qty > 0), deltas, unapplied: left };
}

/**
 * A return with no replacement undoes the cover: the request can be ordered again.
 * A replacement keeps the cover and only clears the received count.
 */
export function releaseReturn(allocations, qty, { replacementExpected = false } = {}) {
  let left = Math.max(0, Number(qty) || 0);
  const next = copyAllocations(allocations);
  const deltas = [];
  for (const row of next) {
    if (left <= 0) break;
    const room = row.receivedQty;
    if (room <= 0) continue;
    const take = Math.min(room, left);
    row.receivedQty -= take;
    if (!replacementExpected) row.qty -= take;
    left -= take;
    deltas.push({
      demandId: row.demandId,
      received: -take,
      released: replacementExpected ? 0 : take,
    });
  }
  return { allocations: next.filter((row) => row.qty > 0), deltas, unapplied: left };
}

export function releaseAllAllocations(allocations) {
  const next = copyAllocations(allocations);
  return {
    allocations: [],
    deltas: next
      .filter((row) => row.qty > 0 || row.receivedQty > 0)
      .map((row) => ({
        demandId: row.demandId,
        released: row.qty,
        received: -row.receivedQty,
      })),
  };
}

/**
 * Receipts move the status. Approval, cancellation, and drafts do not go
 * through here: those are decisions, not a consequence of the quantities.
 */
export function statusFromReceipts(lines) {
  const expects = lines.some((line) => stillExpected(line) > 0);
  const received = lines.some((line) => Number(line.acceptedQty) > 0);
  if (!expects) return 'closed';
  if (received) return 'partially_received';
  // Still with the supplier. Falling back to "approved" would look like the
  // order had never been placed.
  return 'placed';
}

/**
 * Header totals from the lines.
 *
 * `acceptedStockQty` stays gross on purpose: the "goods were received, so the
 * order can no longer be cancelled or edited" checks read it. Net received for
 * display is `acceptedStockQty - returnedStockQty`.
 */
export function rollupLines(lines) {
  const acc = {
    subtotalPaise: 0,
    gstPaise: 0,
    totalPaise: 0,
    orderedStockQty: 0,
    acceptedStockQty: 0,
    returnedStockQty: 0,
    lineCount: 0,
  };
  for (const line of lines) {
    acc.subtotalPaise += Number(line.taxablePaise) || 0;
    acc.gstPaise += Number(line.gstPaise) || 0;
    acc.totalPaise += Number(line.totalPaise) || 0;
    acc.orderedStockQty += Number(line.orderedQty) || 0;
    acc.acceptedStockQty += Number(line.acceptedQty) || 0;
    acc.returnedStockQty += Number(line.returnedQty) || 0;
    acc.lineCount += 1;
  }
  return acc;
}

/**
 * Earliest delivery date.
 * Open lines only once the order is placed, so a fully received line does not
 * keep the order looking overdue. Before approval every dated line counts,
 * because nothing is open yet and the buyer still wants the date on the list.
 */
export function earliestDeliveryDate(lines, { onlyOpen = false } = {}) {
  let best = null;
  for (const line of lines) {
    if (onlyOpen && !line.isOpen) continue;
    if (!line.nextDeliveryDate) continue;
    const time = new Date(line.nextDeliveryDate).getTime();
    if (Number.isNaN(time)) continue;
    if (best === null || time < best) best = time;
  }
  return best === null ? null : new Date(best);
}

/** Calendar date stored as UTC midnight, so India (UTC+5:30) shows the same day. */
export function parseCalendarDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function formatCalendarDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

/** India has no daylight saving. Purchasing dates are this calendar, stored as UTC midnight. */
const INDIA_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/**
 * The business calendar day for a moment, as UTC midnight.
 * 20:00 UTC is already the next morning in India, so "due today" must not use UTC.
 */
export function businessToday(now = new Date()) {
  const shifted = new Date(now.getTime() + INDIA_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

/**
 * Reorder figures for one item.
 *
 * Below minimum means on hand plus what is already on an approved order
 * is under min. The saved reorder quantity is what "Start order" uses.
 * "To reach max" is shown beside it and is used only when nothing was saved.
 * A shortfall is the last resort, when the saved quantity and the max are both zero.
 */
export function reorderPosition({ minStock = 0, maxStock = 0, reorderQty = 0, onHand = 0, onOrder = 0 } = {}) {
  const min = Math.max(0, Number(minStock) || 0);
  const max = Math.max(0, Number(maxStock) || 0);
  const onHandQty = Math.max(0, Number(onHand) || 0);
  const onOrderQty = Math.max(0, Number(onOrder) || 0);
  const covered = onHandQty + onOrderQty;
  const toReachMax = Math.max(0, Math.ceil(max - covered));
  const shortfall = Math.max(0, Math.ceil(min - covered));
  const saved = Math.max(0, Math.round(Number(reorderQty) || 0));
  const suggestedQty = saved > 0 ? saved : toReachMax > 0 ? toReachMax : shortfall;
  return {
    onHand: onHandQty,
    onOrder: onOrderQty,
    covered,
    belowMinimum: min > 0 && max > 0 && covered < min,
    shortfall,
    toReachMax,
    savedReorderQty: saved,
    suggestedQty,
  };
}

/** Inclusive start and exclusive end of a YYYY-MM month, in the same UTC-midnight form. */
export function calendarMonthRange(month) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]);
  if (monthIndex < 1 || monthIndex > 12) return null;
  return {
    start: new Date(Date.UTC(year, monthIndex - 1, 1)),
    end: new Date(Date.UTC(year, monthIndex, 1)),
  };
}

/**
 * The sentence under the qty field: "10 Carton = 120 Pcs at ₹100.00/Pc".
 * Returns '' when the numbers are not usable yet, so the form can stay quiet
 * while the buyer is still typing.
 */
export function describeOrderLine({
  orderQty,
  orderUnit,
  unitsPerOrderUnit,
  stockUnit,
  ratePerOrderUnitPaise,
}) {
  const stockQty = stockQtyFromOrder(orderQty, unitsPerOrderUnit);
  const perStock = ratePerStockUnitPaise(ratePerOrderUnitPaise, unitsPerOrderUnit);
  if (stockQty === null || perStock === null) return '';
  const unit = stockUnit || orderUnit;
  if (Number(unitsPerOrderUnit) === 1) {
    return `${orderQty} ${unit} at ${formatPaise(ratePerOrderUnitPaise)}/${unit}`;
  }
  return `${orderQty} ${orderUnit} = ${stockQty} ${unit} at ${formatPaise(perStock)}/${unit}`;
}
