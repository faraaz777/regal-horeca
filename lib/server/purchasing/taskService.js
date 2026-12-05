import 'server-only';

import PurchaseDemand from '@/lib/models/PurchaseDemand';
import PurchaseOrder from '@/lib/models/PurchaseOrder';
import PurchaseOrderLine from '@/lib/models/PurchaseOrderLine';
import { toOrderSummary } from '@/lib/server/purchasing/presenters';
import { businessToday, formatCalendarDate } from '@/lib/shared/purchaseMath';
import { DEMAND_STATUS, PURCHASE_ORDER_STATUS } from '@/lib/shared/purchasingConstants';

/**
 * Task Service
 *
 * Responsible for:
 * - The live list behind the Super Admin Notifications page
 * - The count shown on the sidebar badge
 *
 * Every task is read from the current state of orders, lines and requests,
 * never from stored notification rows. A stored row says "this happened"
 * and stays after someone fixes it; a live query stops listing the task the
 * moment it is done, so the page and the badge cannot go stale.
 *
 * Does NOT write anything and does NOT decide an order. Approval stays in
 * the order action route.
 *
 * Tasks:
 * - Orders waiting for approval
 * - Open deliveries past their promised date, grouped per order
 * - The same item requested more than once and not yet ordered
 */

/** A page of tasks is a to-do list, not a register. */
const TASK_LIMIT = 50;

/**
 * Requests that are still on the desk. Once a request is on an order its
 * quantity is covered, and a second request for the item is no longer a
 * risk of buying twice, so ordered states are left out.
 */
const UNORDERED_DEMAND = [DEMAND_STATUS.OPEN, DEMAND_STATUS.APPROVED, DEMAND_STATUS.ON_HOLD];

const DAY_MS = 24 * 60 * 60 * 1000;

const APPROVAL_FIELDS =
  'poNumber partyId partyName partyCode status isUrgent lineCount orderedStockQty totalPaise submittedAt createdAt createdBy';

function overdueMatch(today) {
  return { isOpen: true, nextDeliveryDate: { $lt: today, $ne: null } };
}

function duplicateMatch() {
  return { productId: { $ne: null }, status: { $in: UNORDERED_DEMAND } };
}

/**
 * Counts only. The sidebar badge polls this, so it avoids loading rows:
 * each count is served by an existing index.
 */
export async function countTasks({ now = new Date() } = {}) {
  const today = businessToday(now);
  const [approvals, overdueRows, duplicateRows] = await Promise.all([
    PurchaseOrder.countDocuments({ status: PURCHASE_ORDER_STATUS.SUBMITTED }),
    PurchaseOrderLine.aggregate([
      { $match: overdueMatch(today) },
      { $group: { _id: '$purchaseOrderId' } },
      { $count: 'total' },
    ]),
    PurchaseDemand.aggregate([
      { $match: duplicateMatch() },
      { $group: { _id: '$productId', count: { $sum: 1 } } },
      { $match: { count: { $gte: 2 } } },
      { $count: 'total' },
    ]),
  ]);

  const overdue = overdueRows[0]?.total || 0;
  const duplicates = duplicateRows[0]?.total || 0;
  return { approvals, overdue, duplicates, total: approvals + overdue + duplicates };
}

async function listApprovals() {
  const orders = await PurchaseOrder.find({ status: PURCHASE_ORDER_STATUS.SUBMITTED })
    .sort({ isUrgent: -1, submittedAt: 1 })
    .limit(TASK_LIMIT)
    .select(APPROVAL_FIELDS)
    .lean();
  // Super Admin approves, so rates are shown. Other roles never reach this.
  return orders.map((order) => toOrderSummary(order, { includeRates: true }));
}

/**
 * One row per order, not per line: an order with five late items is one
 * decision ("chase the supplier"), not five.
 */
async function listOverdue(today) {
  const groups = await PurchaseOrderLine.aggregate([
    { $match: overdueMatch(today) },
    { $sort: { nextDeliveryDate: 1 } },
    {
      $group: {
        _id: '$purchaseOrderId',
        poNumber: { $first: '$poNumber' },
        partyName: { $first: '$partyName' },
        productTitle: { $first: '$productTitle' },
        oldest: { $first: '$nextDeliveryDate' },
        lineCount: { $sum: 1 },
      },
    },
    { $sort: { oldest: 1 } },
    { $limit: TASK_LIMIT },
  ]);

  return groups.map((group) => ({
    orderId: String(group._id),
    poNumber: group.poNumber || '',
    partyName: group.partyName || '',
    productTitle: group.productTitle || '',
    lineCount: group.lineCount,
    oldestDate: formatCalendarDate(group.oldest),
    daysLate: Math.max(1, Math.round((today.getTime() - new Date(group.oldest).getTime()) / DAY_MS)),
  }));
}

/**
 * Grouped in the database, then matched on count, so the page never loads
 * every open request just to find the repeats.
 */
async function listDuplicates() {
  const groups = await PurchaseDemand.aggregate([
    { $match: duplicateMatch() },
    { $sort: { createdAt: 1 } },
    {
      $group: {
        _id: '$productId',
        productTitle: { $first: '$productTitle' },
        stockUnit: { $first: '$stockUnit' },
        firstDemandId: { $first: '$_id' },
        count: { $sum: 1 },
        qty: { $sum: '$qty' },
      },
    },
    { $match: { count: { $gte: 2 } } },
    { $sort: { count: -1, qty: -1 } },
    { $limit: TASK_LIMIT },
  ]);

  return groups.map((group) => ({
    productId: String(group._id),
    productTitle: group.productTitle || '',
    stockUnit: group.stockUnit || 'Pcs',
    firstDemandId: String(group.firstDemandId),
    requestCount: group.count,
    totalQty: group.qty,
  }));
}

export async function listTasks({ now = new Date() } = {}) {
  const today = businessToday(now);
  const [counts, approvals, overdue, duplicates] = await Promise.all([
    countTasks({ now }),
    listApprovals(),
    listOverdue(today),
    listDuplicates(),
  ]);
  return { counts, approvals, overdue, duplicates };
}
