import 'server-only';

import mongoose from 'mongoose';
import PurchaseOrder from '@/lib/models/PurchaseOrder';
import PurchaseOrderLine from '@/lib/models/PurchaseOrderLine';
import {
  businessToday,
  formatCalendarDate,
  netReceivedQty,
  parseCalendarDate,
} from '@/lib/shared/purchaseMath';

/**
 * Delivery Service
 *
 * Reads open purchase-order lines. An open line is a placed order that still
 * expects goods. It stays on this page from the moment it is placed until
 * nothing is still expected, whether or not a date was filled in. A closed,
 * cancelled, or not-yet-placed order is not open, so it is not listed.
 *
 * A date before today is overdue, including after a partial receipt, until
 * someone moves that date or the rest arrives. No date is not overdue: there
 * is nothing to be late against, and the row says so. The calendar only
 * plots lines that have a date.
 *
 * Responsible for:
 * - The headline numbers (late, due today, next 7 days, waiting for a rack)
 * - The weekly cadence strip: how many items are due on each day
 * - One table row per ORDER, not per line: an order with five late items is
 *   one thing to chase, not five
 *
 * Writes nothing. Overdue deliveries reach Super Admin through the live
 * Notifications page (taskService), and only when a promised date was missed.
 * Does NOT receive goods or move dates; those stay in receivingService.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const HEATMAP_WEEKS = 6;
/** The suppliers filter is a dropdown; a longer list is not a dropdown. */
const SUPPLIER_LIMIT = 100;

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Monday of the week that holds `date`, as UTC midnight (India calendar). */
function mondayOf(date) {
  const weekday = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - weekday * DAY_MS);
}

function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

/**
 * Search and supplier narrow the table and the tab counts, but not the
 * headline tiles: the tiles answer "how is the whole desk", the tabs answer
 * "how many in what I am looking at".
 *
 * The search is a regex over open lines only. Open lines are the small,
 * indexed working set (placed orders still expecting goods), not the whole
 * order history, so a scan of them is cheap; closed lines are never read.
 */
function narrowMatch({ q, partyId }) {
  const match = { isOpen: true };
  if (partyId) match.partyId = new mongoose.Types.ObjectId(partyId);
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    match.$or = [{ poNumber: pattern }, { partyName: pattern }, { productTitle: pattern }, { sku: pattern }];
  }
  return match;
}

/**
 * Date tabs compare a real promise. A missing date does not match "before
 * today", so it cannot land in Overdue, Today, or Upcoming. A clicked day is
 * the same: the cadence strip has no cell for "no date".
 *
 * Partly received is not a line filter. One line can be finished while
 * another is untouched; the finished line is no longer open, so matching
 * accepted quantity on open lines would hide that order.
 */
function tabMatch(base, { section, day, today }) {
  const match = { ...base };
  const dayDate = day ? parseCalendarDate(day) : null;
  if (dayDate) {
    match.nextDeliveryDate = dayDate;
  } else if (section === 'overdue') {
    match.nextDeliveryDate = { $lt: today, $ne: null };
  } else if (section === 'today') {
    match.nextDeliveryDate = today;
  } else if (section === 'upcoming') {
    match.nextDeliveryDate = { $gt: today };
  }
  return match;
}

/** Open orders that have already accepted some goods and still expect more. */
async function partialOrderIds(lineMatch) {
  const ids = await PurchaseOrderLine.distinct('purchaseOrderId', lineMatch);
  if (!ids.length) return [];
  const orders = await PurchaseOrder.find({ _id: { $in: ids }, acceptedStockQty: { $gt: 0 } })
    .select('_id')
    .lean();
  return orders.map((order) => order._id);
}

/**
 * Counts of ORDERS, not lines, in one pass over the matched open lines.
 *
 * An order can sit in two buckets (one line late, another due today), which
 * matches how the tabs list it. `all` counts each order once.
 */
async function loadStats(match, { today, weekEnd, withSuppliers }) {
  const facets = {
    buckets: [
      { $group: { _id: { order: '$purchaseOrderId', bucket: '$bucket' }, lines: { $sum: 1 } } },
      { $group: { _id: '$_id.bucket', orders: { $sum: 1 }, lines: { $sum: '$lines' } } },
    ],
    all: [{ $group: { _id: '$purchaseOrderId' } }, { $count: 'n' }],
    week: [
      { $match: { nextDeliveryDate: { $gte: today, $lt: weekEnd } } },
      { $group: { _id: '$purchaseOrderId' } },
      { $count: 'n' },
    ],
  };
  if (withSuppliers) {
    facets.suppliers = [
      { $group: { _id: { party: '$partyId', order: '$purchaseOrderId' }, name: { $first: '$partyName' } } },
      { $group: { _id: '$_id.party', name: { $first: '$name' }, orders: { $sum: 1 } } },
      { $sort: { name: 1 } },
      { $limit: SUPPLIER_LIMIT },
    ];
  }

  const [[result], partialIds] = await Promise.all([
    PurchaseOrderLine.aggregate([
      { $match: match },
      {
        $addFields: {
          bucket: {
            $switch: {
              branches: [
                /**
                 * A blank date is not "upcoming". $lt against null is false,
                 * so without this branch those lines would fall through and
                 * inflate the upcoming count.
                 */
                {
                  case: {
                    $in: [{ $type: '$nextDeliveryDate' }, ['null', 'missing']],
                  },
                  then: 'undated',
                },
                { case: { $lt: ['$nextDeliveryDate', today] }, then: 'overdue' },
                { case: { $eq: ['$nextDeliveryDate', today] }, then: 'today' },
              ],
              default: 'upcoming',
            },
          },
        },
      },
      { $facet: facets },
    ]),
    partialOrderIds(match),
  ]);

  const bucket = (name) => result.buckets.find((row) => row._id === name) || { orders: 0, lines: 0 };
  return {
    overdue: bucket('overdue'),
    today: bucket('today'),
    upcoming: bucket('upcoming'),
    undated: bucket('undated'),
    all: result.all[0]?.n || 0,
    partial: partialIds.length,
    week: result.week[0]?.n || 0,
    suppliers: (result.suppliers || []).map((row) => ({
      id: String(row._id),
      name: row.name || '',
      orders: row.orders,
    })),
  };
}

async function loadHeatmap(start, end) {
  const groups = await PurchaseOrderLine.aggregate([
    { $match: { isOpen: true, nextDeliveryDate: { $gte: start, $lt: end } } },
    { $group: { _id: '$nextDeliveryDate', count: { $sum: 1 } } },
  ]);
  return groups.map((group) => ({ date: formatCalendarDate(group._id), count: group.count }));
}

async function loadRows(match, { today, page, limit }) {
  const [result] = await PurchaseOrderLine.aggregate([
    { $match: match },
    {
      /**
       * Dated lines sort first so the row names the soonest promise. $min
       * already ignores null, so an order with one dated line and one blank
       * line keeps the real date.
       */
      $addFields: {
        dateRank: {
          $cond: [{ $in: [{ $type: '$nextDeliveryDate' }, ['null', 'missing']] }, 1, 0],
        },
      },
    },
    { $sort: { dateRank: 1, nextDeliveryDate: 1, poNumber: 1 } },
    {
      $group: {
        _id: '$purchaseOrderId',
        poNumber: { $first: '$poNumber' },
        partyId: { $first: '$partyId' },
        partyName: { $first: '$partyName' },
        itemTitle: { $first: '$productTitle' },
        promisedDate: { $min: '$nextDeliveryDate' },
        lineCount: { $sum: 1 },
        moved: { $max: '$rescheduleCount' },
      },
    },
    /**
     * No date sorts ahead of every real promise (epoch is before any
     * purchasing date) so a blank promise is the first thing on All.
     */
    { $addFields: { sortDate: { $ifNull: ['$promisedDate', new Date(0)] } } },
    { $sort: { sortDate: 1, poNumber: 1 } },
    {
      $facet: {
        rows: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: 'n' }],
      },
    },
  ]);

  const groups = result.rows;
  /**
   * Progress comes from the order header, fetched once for the page, not per
   * row. Summing line quantities would mix pieces and cartons.
   */
  const headers = groups.length
    ? await PurchaseOrder.find({ _id: { $in: groups.map((group) => group._id) } })
        .select('isUrgent orderedStockQty acceptedStockQty returnedStockQty')
        .lean()
    : [];
  const headerById = new Map(headers.map((header) => [String(header._id), header]));

  const rows = groups.map((group) => {
    const header = headerById.get(String(group._id)) || {};
    const promisedKey = formatCalendarDate(group.promisedDate);
    const daysFromToday = promisedKey
      ? Math.round((new Date(group.promisedDate).getTime() - today.getTime()) / DAY_MS)
      : null;
    const section = !promisedKey
      ? 'undated'
      : daysFromToday < 0
        ? 'overdue'
        : daysFromToday === 0
          ? 'today'
          : 'upcoming';
    return {
      orderId: String(group._id),
      poNumber: group.poNumber || '',
      partyId: group.partyId ? String(group.partyId) : null,
      partyName: group.partyName || '',
      itemTitle: group.itemTitle || '',
      lineCount: group.lineCount,
      promisedDate: promisedKey,
      daysFromToday,
      section,
      moved: group.moved || 0,
      isUrgent: Boolean(header.isUrgent),
      orderedQty: Number(header.orderedStockQty) || 0,
      receivedQty: netReceivedQty({
        acceptedQty: header.acceptedStockQty,
        returnedQty: header.returnedStockQty,
      }),
    };
  });

  return { rows, total: result.total[0]?.n || 0 };
}

/**
 * Everything the Deliveries page needs in one response.
 *
 * Headline tiles stay operational: late, due today, next week, and goods
 * already received that are still waiting for a rack. No money is returned.
 */
export async function listDeliveries({
  from = '',
  section = 'all',
  day = '',
  q = '',
  partyId = '',
  page = 1,
  limit = 15,
} = {}) {
  const today = businessToday();
  const weekEnd = addDays(today, 7);
  const start = mondayOf((from && parseCalendarDate(from)) || today);
  const end = addDays(start, HEATMAP_WEEKS * 7);
  const filtered = Boolean(q || partyId);

  const base = { isOpen: true };
  const narrowed = narrowMatch({ q, partyId });
  const rowMatch = tabMatch(narrowed, { section, day, today });
  if (!day && section === 'partial') {
    rowMatch.purchaseOrderId = { $in: await partialOrderIds(narrowed) };
  }

  const [stats, tabStats, days, waitingForRack, table] = await Promise.all([
    loadStats(base, { today, weekEnd, withSuppliers: true }),
    // Tab counts follow the search; skip the second pass when nothing narrows.
    filtered ? loadStats(narrowed, { today, weekEnd }) : null,
    loadHeatmap(start, end),
    // Served by the partial index on waitingQty > 0.
    PurchaseOrderLine.countDocuments({ waitingQty: { $gt: 0 } }),
    loadRows(rowMatch, { today, page, limit }),
  ]);
  const tabs = tabStats || stats;

  return {
    today: formatCalendarDate(today),
    from: formatCalendarDate(start),
    to: formatCalendarDate(addDays(end, -1)),
    section: day ? '' : section,
    day,
    days,
    counts: {
      overdueOrders: stats.overdue.orders,
      overdueLines: stats.overdue.lines,
      todayOrders: stats.today.orders,
      todayLines: stats.today.lines,
      weekOrders: stats.week,
      openOrders: stats.all,
    },
    tabs: {
      all: tabs.all,
      overdue: tabs.overdue.orders,
      today: tabs.today.orders,
      upcoming: tabs.upcoming.orders,
      partial: tabs.partial,
    },
    suppliers: stats.suppliers,
    waitingForRack,
    rows: table.rows,
    total: table.total,
  };
}

/**
 * Daily check, now read-only. It used to write one overdue notice per day,
 * which stayed in the inbox after the delivery was fixed. Overdue deliveries
 * are listed live on the Notifications page (taskService), so nothing is
 * written. The route still returns the counts for the cron log.
 */
export async function runDeliveryReminders({ now = new Date() } = {}) {
  const today = businessToday(now);
  const todayKey = formatCalendarDate(today);
  const [due, overdue] = await Promise.all([
    PurchaseOrderLine.countDocuments({ isOpen: true, nextDeliveryDate: today }),
    PurchaseOrderLine.countDocuments({ isOpen: true, nextDeliveryDate: { $lt: today, $ne: null } }),
  ]);

  return { today: todayKey, due, overdue, created: 0 };
}
