import 'server-only';

import mongoose from 'mongoose';
import Location from '@/lib/models/Location';
import Party from '@/lib/models/Party';
import Product from '@/lib/models/Product';
import PurchaseOrder from '@/lib/models/PurchaseOrder';
import PurchaseOrderLine from '@/lib/models/PurchaseOrderLine';
import { logAudit } from '@/lib/server/audit/logAudit';
import AuditLog from '@/lib/server/models/AuditLog';
import { runInTransaction } from '@/lib/server/inventory/stockLedgerService';
import { applyAllocationDeltas, flushDemandNotices } from '@/lib/server/purchasing/demandAllocation';
import { nextDocumentNumber } from '@/lib/server/purchasing/documentNumber';
import { PurchasingError, translateWriteError } from '@/lib/server/purchasing/errors';
import {
  businessToday,
  earliestDeliveryDate,
  lineAmounts,
  orderQtyCoversReceipts,
  parseCalendarDate,
  PLACED_ORDER_STATUSES,
  ratePerStockUnitPaise,
  releaseAllAllocations,
  releaseUnreceived,
  rollupLines,
  rupeesToPaise,
  stillExpected,
  stockQtyFromOrder,
} from '@/lib/shared/purchaseMath';
import { DOCUMENT_PREFIX, PURCHASE_ORDER_STATUS } from '@/lib/shared/purchasingConstants';
import { ensurePartyCatalogFromPlacedLines } from '@/lib/server/purchasing/partyService';

/**
 * Purchase Order Service
 *
 * Responsible for:
 * - Drafting an order against a party
 * - Submitting it for Super Admin approval
 * - Approval (budget), placing with the supplier, send-back, and cancellation
 * - Revising a committed order before anything is received
 *
 * Does NOT receive goods or post stock. Receiving is the only writer of
 * accepted quantities. Approval is not placement: only a placed order counts
 * as supply on the way, and only then does its rate become price history.
 *
 * Removing a line, swapping its item, or cutting its quantity before any
 * receipt releases the requirement cover that no longer fits. The notice
 * goes out only after the transaction commits.
 *
 * Changing the party, the branch, the unit, the quantity, or the rate on an
 * approved or placed order withdraws it back to awaiting approval. A date, a
 * note, or the urgent flag does not.
 */

const PLACED = new Set(PLACED_ORDER_STATUSES);
const EDITABLE = new Set([
  PURCHASE_ORDER_STATUS.DRAFT,
  PURCHASE_ORDER_STATUS.SUBMITTED,
  PURCHASE_ORDER_STATUS.APPROVED,
  PURCHASE_ORDER_STATUS.PLACED,
]);

const LIST_FIELDS =
  'poNumber partyId partyName partyCode status isUrgent totalPaise lineCount orderedStockQty acceptedStockQty returnedStockQty nextDeliveryDate createdAt submittedAt approvedAt placedAt createdBy';

function actorSnapshot(actor) {
  return {
    userId: mongoose.isValidObjectId(actor?.userId) ? actor.userId : null,
    name: actor?.name || '',
  };
}

/**
 * Orders waiting for approval are not written as notification rows. The
 * Notifications page reads the submitted orders live (taskService), so an
 * approved order leaves it at once. A stored row stayed behind saying
 * "waiting for approval" long after the decision.
 */

/**
 * Orders approved before placement existed were already with the supplier:
 * approval used to write `orderedAt`. Those become `placed`, with the
 * approver recorded as the person who placed them. New approvals leave
 * `orderedAt` empty, so they are not touched.
 *
 * Partly received and closed orders only gain the placed stamp. Their
 * status is already past placement.
 */
export async function backfillLegacyPlaced() {
  const headers = await PurchaseOrder.find({
    status: PURCHASE_ORDER_STATUS.APPROVED,
    placedAt: null,
    approvedAt: { $ne: null },
  })
    .select('_id approvedAt approvedBy')
    .limit(100)
    .lean();

  if (headers.length) {
    const withHistory = await PurchaseOrderLine.distinct('purchaseOrderId', {
      purchaseOrderId: { $in: headers.map((header) => header._id) },
      orderedAt: { $ne: null },
    });
    const placed = new Set(withHistory.map(String));
    for (const header of headers) {
      if (!placed.has(String(header._id))) continue;
      await PurchaseOrder.updateOne(
        { _id: header._id, status: PURCHASE_ORDER_STATUS.APPROVED, placedAt: null },
        { $set: { status: PURCHASE_ORDER_STATUS.PLACED, placedAt: header.approvedAt, placedBy: header.approvedBy || null } }
      );
    }
  }

  await PurchaseOrder.updateMany(
    {
      status: { $in: [PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED, PURCHASE_ORDER_STATUS.CLOSED] },
      placedAt: null,
      approvedAt: { $ne: null },
    },
    [{ $set: { placedAt: '$approvedAt', placedBy: '$approvedBy' } }]
  );
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isPlaced(status) {
  return PLACED.has(status);
}

async function loadParty(partyId, { allowInactive = false } = {}) {
  const party = await Party.findById(partyId).lean();
  if (!party) throw new PurchasingError('Party not found', { status: 404, code: 'NOT_FOUND' });
  if (!party.isActive && !allowInactive) {
    throw new PurchasingError('This party is inactive. Activate it before ordering.', {
      status: 422,
      code: 'PARTY_INACTIVE',
    });
  }
  return party;
}

async function loadBranch(branchId) {
  if (!branchId) return null;
  const branch = await Location.findOne({ _id: branchId, level: 'branch', isActive: true })
    .select('name code')
    .lean();
  if (!branch) {
    throw new PurchasingError('Choose a branch to receive the goods into', {
      status: 422,
      code: 'BRANCH_REQUIRED',
    });
  }
  return branch;
}

/**
 * Parents are families, not items that can be received. Deleted items are
 * refused so a receipt can never post stock to a product that was removed.
 */
async function loadProducts(productIds) {
  const unique = [...new Set(productIds.map(String))];
  const rows = await Product.find({ _id: { $in: unique } })
    .select('title sku barcode stockUnit gstPercent productType deletedAt')
    .lean();
  const byId = new Map(rows.map((row) => [String(row._id), row]));
  for (const id of unique) {
    const product = byId.get(id);
    if (!product || product.deletedAt) {
      throw new PurchasingError('One of the items is no longer available', {
        status: 422,
        code: 'PRODUCT_NOT_FOUND',
      });
    }
    if (product.productType === 'parent') {
      throw new PurchasingError(
        `${product.title || 'This item'} is a product family. Choose one of its variants.`,
        { status: 422, code: 'PARENT_NOT_PURCHASABLE' }
      );
    }
  }
  return byId;
}

function partySnapshot(party) {
  return {
    partyId: party._id,
    partyName: party.name || '',
    partyCode: party.code || '',
    partyGstin: party.gstin || '',
    partyPhone: party.phone || '',
  };
}

function gstPercentOf(product) {
  const value = Number(product.gstPercent);
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(100, value);
}

/**
 * Turns one form line into the stored numbers. Throws when the pack would
 * not be a whole number of stock units, which receiving could not post.
 */
function priceLine(input, product) {
  const orderedQty = stockQtyFromOrder(input.orderQty, input.unitsPerOrderUnit);
  const rate = rupeesToPaise(input.rateRupees);
  const perStock = rate === null ? null : ratePerStockUnitPaise(rate, input.unitsPerOrderUnit);
  const amounts =
    rate === null ? null : lineAmounts({ orderQty: input.orderQty, ratePerOrderUnitPaise: rate, gstPercent: gstPercentOf(product) });
  if (orderedQty === null || perStock === null || amounts === null) {
    throw new PurchasingError(`Check the quantity and rate for ${product.title || 'an item'}`, {
      status: 422,
      code: 'INVALID_LINE',
    });
  }
  return {
    productId: product._id,
    productTitle: product.title || '',
    sku: product.sku || '',
    barcode: product.barcode || '',
    stockUnit: product.stockUnit || 'Pcs',
    orderUnit: input.orderUnit,
    unitsPerOrderUnit: input.unitsPerOrderUnit,
    orderQty: input.orderQty,
    ratePerOrderUnitPaise: rate,
    ratePerStockUnitPaise: perStock,
    gstPercent: gstPercentOf(product),
    ...amounts,
    orderedQty,
  };
}

function sameCommercial(previous, next) {
  return (
    String(previous.productId) === String(next.productId) &&
    previous.orderQty === next.orderQty &&
    previous.unitsPerOrderUnit === next.unitsPerOrderUnit &&
    previous.orderUnit === next.orderUnit &&
    previous.ratePerOrderUnitPaise === next.ratePerOrderUnitPaise
  );
}

function applyProgress(order, lines) {
  const totals = rollupLines(lines);
  order.subtotalPaise = totals.subtotalPaise;
  order.gstPaise = totals.gstPaise;
  order.totalPaise = totals.totalPaise;
  order.lineCount = totals.lineCount;
  order.orderedStockQty = totals.orderedStockQty;
  order.acceptedStockQty = totals.acceptedStockQty;
  order.returnedStockQty = totals.returnedStockQty;
  order.nextDeliveryDate = earliestDeliveryDate(lines, { onlyOpen: isPlaced(order.status) });
}

/**
 * A placed order is the latest approval, not the latest draft. Recomputed
 * rather than set blindly so cancelling the only order drops the party out
 * of the Suppliers filter.
 */
async function recomputeLastOrderedAt(partyId, session) {
  if (!partyId) return;
  const latest = await PurchaseOrder.findOne({
    partyId,
    status: { $in: PLACED_ORDER_STATUSES },
  })
    .sort({ placedAt: -1 })
    .select('placedAt')
    .session(session)
    .lean();
  await Party.updateOne(
    { _id: partyId },
    { $set: { lastOrderedAt: latest?.placedAt || null } },
    { session }
  );
}

/**
 * Writes the line list for an order.
 *
 * Receipt quantities already on a line are kept. A line that has been received
 * cannot be removed or pointed at a different item, and its ordered quantity
 * cannot drop below what arrived.
 */
/**
 * One promised day for the PO. Prefer the header field; fall back to the
 * first line date so reorder / request starters that still send per-line
 * dates keep working until they pass expectedDeliveryDate.
 */
function resolveExpectedDelivery(expectedDeliveryDate, lines = []) {
  if (expectedDeliveryDate !== undefined && expectedDeliveryDate !== null && expectedDeliveryDate !== '') {
    const parsed = parseCalendarDate(expectedDeliveryDate);
    if (!parsed) {
      throw new PurchasingError('Expected delivery is not a real calendar date', {
        status: 422,
        code: 'INVALID_DATE',
      });
    }
    return parsed;
  }
  if (expectedDeliveryDate === null || expectedDeliveryDate === '') return null;
  for (const line of lines) {
    if (!line?.deliveryDate) continue;
    const parsed = parseCalendarDate(line.deliveryDate);
    if (parsed) return parsed;
  }
  return null;
}

async function writeLines(order, inputs, products, { session, placed, orderedAt, demandNotices, expectedDelivery }) {
  const existing = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session);
  const existingById = new Map(existing.map((line) => [String(line._id), line]));
  const kept = new Set();
  const seenProducts = new Set();
  const fresh = [];
  /**
   * Same calendar day on every line. Deliveries / overdue / reschedule still
   * read line.nextDeliveryDate; the form only edits the order-level promise.
   */
  const delivery = expectedDelivery === undefined ? null : expectedDelivery;

  for (const input of inputs) {
    const productKey = String(input.productId);
    if (seenProducts.has(productKey)) {
      throw new PurchasingError('This item is already on the order. Change its quantity instead.', {
        status: 422,
        code: 'DUPLICATE_LINE',
      });
    }
    seenProducts.add(productKey);

    const product = products.get(productKey);
    const priced = priceLine(input, product);

    const previous = input.id ? existingById.get(String(input.id)) : null;
    if (input.id && !previous) {
      throw new PurchasingError('One of the lines is not on this order', { status: 422, code: 'LINE_NOT_FOUND' });
    }
    if (previous && String(previous.productId) !== productKey && Number(previous.acceptedQty) > 0) {
      throw new PurchasingError(`${previous.productTitle} has already been received and cannot be swapped`, {
        status: 409,
        code: 'LINE_RECEIVED',
      });
    }

    const receipt = {
      orderedQty: priced.orderedQty,
      acceptedQty: previous?.acceptedQty || 0,
      replacementQty: previous?.replacementQty || 0,
      shortClosedQty: previous?.shortClosedQty || 0,
    };
    if (!orderQtyCoversReceipts(receipt)) {
      throw new PurchasingError(
        `${priced.productTitle} is already received or closed for more than this quantity`,
        { status: 422, code: 'BELOW_RECEIVED' }
      );
    }
    const expectedQty = stillExpected(receipt);
    const originalDeliveryDate = previous?.originalDeliveryDate || delivery;

    /**
     * Cover is released here, before the line is saved, and only for quantity
     * that has not been received. A receipt locks the order, so this path is
     * the draft and the approved-but-not-yet-received edit.
     */
    const allocationDeltas = [];
    let allocations = previous?.demandAllocations || [];
    let allocationsChanged = false;
    if (previous && String(previous.productId) !== productKey) {
      allocationDeltas.push(...releaseAllAllocations(allocations).deltas);
      allocations = [];
      allocationsChanged = true;
    } else if (previous) {
      const covered = allocations.reduce((sum, row) => sum + (Number(row.qty) || 0), 0);
      if (covered > priced.orderedQty) {
        const released = releaseUnreceived(allocations, covered - priced.orderedQty);
        allocationDeltas.push(...released.deltas);
        allocations = released.allocations;
        allocationsChanged = true;
      }
    }

    const fields = {
      ...priced,
      purchaseOrderId: order._id,
      partyId: order.partyId,
      partyName: order.partyName,
      poNumber: order.poNumber,
      expectedQty,
      isOpen: placed && expectedQty > 0,
      orderedAt: placed ? previous?.orderedAt || orderedAt : null,
      originalDeliveryDate,
      nextDeliveryDate: delivery,
    };

    if (previous) {
      previous.set(fields);
      if (allocationsChanged) {
        previous.demandAllocations = allocations;
        previous.markModified('demandAllocations');
      }
      await previous.save({ session });
      kept.add(String(previous._id));
      if (allocationDeltas.length) {
        const notices = await applyAllocationDeltas(allocationDeltas, session, {
          reason: 'order_edit',
          sourceId: order._id,
        });
        if (demandNotices) demandNotices.push(...notices);
      }
    } else {
      fresh.push({
        ...fields,
        acceptedQty: 0,
        rejectedQty: 0,
        returnedQty: 0,
        replacementQty: 0,
        shortClosedQty: 0,
        rescheduleCount: 0,
        demandAllocations: [],
      });
    }
  }

  for (const previous of existing) {
    if (kept.has(String(previous._id))) continue;
    if (Number(previous.acceptedQty) > 0 || Number(previous.returnedQty) > 0) {
      throw new PurchasingError(`${previous.productTitle} has receipts and cannot be removed`, {
        status: 409,
        code: 'LINE_RECEIVED',
      });
    }
    const wiped = releaseAllAllocations(previous.demandAllocations);
    if (wiped.deltas.length) {
      const notices = await applyAllocationDeltas(wiped.deltas, session, {
        reason: 'order_edit',
        sourceId: order._id,
      });
      if (demandNotices) demandNotices.push(...notices);
    }
    await PurchaseOrderLine.deleteOne({ _id: previous._id }, { session });
  }

  if (fresh.length) {
    await PurchaseOrderLine.insertMany(fresh, { session });
  }

  return PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session).lean();
}

function assertEditable(order) {
  if (!EDITABLE.has(order.status)) {
    throw new PurchasingError('This order can no longer be edited', { status: 409, code: 'LOCKED' });
  }
  if (Number(order.acceptedStockQty) > 0) {
    throw new PurchasingError('Goods have already been received against this order', {
      status: 409,
      code: 'RECEIVED',
    });
  }
}

async function audit(actor, request, action, order, { before = null, comment = '' } = {}) {
  await logAudit({
    actorId: actor?.userId,
    actorRole: actor?.role,
    action,
    entityType: 'PurchaseOrder',
    entityId: order._id,
    before,
    after: { status: order.status, partyName: order.partyName, lineCount: order.lineCount },
    metadata: {
      actorName: actor?.name || '',
      poNumber: order.poNumber,
      isUrgent: Boolean(order.isUrgent),
      comment: comment || '',
    },
    request,
  });
}

export async function listOrders({ status = '', q = '', page = 1, limit = 25, ownerId = null }) {
  await backfillLegacyPlaced();
  const query = {};
  /**
   * All, and the overdue filter, are the shared book. A status tab is the
   * caller's own orders. Super Admin passes no owner, so every tab is shared
   * and the list can show who created each one.
   */
  const sharedBook = !status || status === 'overdue';
  if (ownerId && !sharedBook) query['createdBy.userId'] = ownerId;

  /**
   * "Open" is not a stored status. It is placed orders that are not finished.
   * Approved-but-not-placed is not open: the supplier has not been told.
   */
  if (status === 'open') {
    query.status = { $in: [PURCHASE_ORDER_STATUS.PLACED, PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED] };
  } else if (status === 'overdue') {
    const today = businessToday();
    const ids = await PurchaseOrderLine.distinct('purchaseOrderId', {
      isOpen: true,
      nextDeliveryDate: { $lt: today, $ne: null },
    });
    query._id = { $in: ids };
  } else if (status) {
    query.status = status;
  }

  const term = String(q || '').trim();
  if (term) {
    const contains = new RegExp(escapeRegex(term), 'i');
    const prefix = new RegExp(`^${escapeRegex(term)}`, 'i');
    /**
     * SKU uses a prefix so the sku index applies. The title match is capped:
     * it is a contains search and must not become the way the list is browsed.
     */
    const [bySku, byTitle] = await Promise.all([
      PurchaseOrderLine.find({ sku: prefix }).select('purchaseOrderId').limit(100).lean(),
      PurchaseOrderLine.find({ productTitle: contains }).select('purchaseOrderId').limit(50).lean(),
    ]);
    const ids = [...bySku, ...byTitle].map((row) => row.purchaseOrderId);
    query.$or = [{ poNumber: contains }, { partyName: contains }, { _id: { $in: ids } }];
  }

  const sort =
    status === PURCHASE_ORDER_STATUS.SUBMITTED
      ? { isUrgent: -1, createdAt: -1 }
      : { createdAt: -1 };

  const today = businessToday();
  const countMatch = ownerId ? { 'createdBy.userId': ownerId } : {};
  const [rows, total, counts, allTotal, overdueIds] = await Promise.all([
    PurchaseOrder.find(query).sort(sort).skip((page - 1) * limit).limit(limit).select(LIST_FIELDS).lean(),
    PurchaseOrder.countDocuments(query),
    PurchaseOrder.aggregate([{ $match: countMatch }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    PurchaseOrder.countDocuments({}),
    PurchaseOrderLine.distinct('purchaseOrderId', {
      isOpen: true,
      nextDeliveryDate: { $lt: today, $ne: null },
    }),
  ]);

  const byStatus = { all: allTotal, overdue: overdueIds.length };
  for (const row of counts) byStatus[row._id] = row.n;
  return { items: rows, total, page, limit, byStatus };
}

/**
 * One batched image lookup for the order detail and receive screens. Child
 * products often have no hero of their own, so the parent fills the gap —
 * same rule as put-away and party history.
 */
async function withLineImages(lines) {
  const ids = [...new Set(lines.map((line) => String(line.productId || '')).filter(Boolean))];
  if (!ids.length) return lines.map((line) => ({ ...line, image: '' }));

  const products = await Product.find({ _id: { $in: ids } })
    .select('heroImage parentProductId')
    .lean();
  const parentIds = [
    ...new Set(
      products
        .filter((product) => !String(product.heroImage || '').trim() && product.parentProductId)
        .map((product) => String(product.parentProductId))
    ),
  ];
  const parents = parentIds.length
    ? await Product.find({ _id: { $in: parentIds } }).select('heroImage').lean()
    : [];
  const parentImage = new Map(parents.map((row) => [String(row._id), row.heroImage || '']));
  const imageById = new Map(
    products.map((product) => {
      const own = String(product.heroImage || '').trim();
      const image =
        own ||
        (product.parentProductId ? parentImage.get(String(product.parentProductId)) || '' : '');
      return [String(product._id), image];
    })
  );

  return lines.map((line) => ({
    ...line,
    image: imageById.get(String(line.productId)) || '',
  }));
}

export async function getOrder(id) {
  await backfillLegacyPlaced();
  const order = await PurchaseOrder.findById(id).lean();
  if (!order) return null;
  const lines = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).sort({ createdAt: 1 }).lean();
  return { order, lines: await withLineImages(lines) };
}

export async function createOrder(input, actor, request = null) {
  const party = await loadParty(input.partyId);
  const branch = await loadBranch(input.branchId);
  const products = await loadProducts((input.lines || []).map((line) => line.productId));

  const saved = await runInTransaction(async (session) => {
    const demandNotices = [];
    const poNumber = await nextDocumentNumber(DOCUMENT_PREFIX.PURCHASE_ORDER, { session });
    const order = new PurchaseOrder({
      poNumber,
      ...partySnapshot(party),
      branchId: branch?._id || null,
      branchName: branch ? branch.name || branch.code || '' : '',
      status: PURCHASE_ORDER_STATUS.DRAFT,
      isUrgent: Boolean(input.isUrgent),
      notes: input.notes || '',
      createdBy: actorSnapshot(actor),
    });
    await order.save({ session });
    const expectedDelivery = resolveExpectedDelivery(input.expectedDeliveryDate, input.lines || []);
    const lines = await writeLines(order, input.lines || [], products, {
      session,
      placed: false,
      orderedAt: null,
      demandNotices,
      expectedDelivery,
    });
    applyProgress(order, lines);
    await order.save({ session });
    return { order: order.toObject(), demandNotices };
  }).catch((error) => {
    throw translateWriteError(error, 'Could not assign an order number. Save again.');
  });

  await audit(actor, request, 'purchase_order.create', saved.order);
  await flushDemandNotices(saved.demandNotices);
  return getOrder(saved.order._id);
}

/**
 * Draft created inside a caller's transaction. Requirements use this so the
 * order and the cover on each request commit together. The caller audits.
 */
export async function createDraftInSession({
  partyId,
  branchId = null,
  notes = '',
  expectedDeliveryDate,
  lines,
  actor,
  session,
}) {
  const party = await loadParty(partyId);
  const branch = await loadBranch(branchId);
  const products = await loadProducts(lines.map((line) => line.productId));
  const poNumber = await nextDocumentNumber(DOCUMENT_PREFIX.PURCHASE_ORDER, { session });
  const order = new PurchaseOrder({
    poNumber,
    ...partySnapshot(party),
    branchId: branch?._id || null,
    branchName: branch ? branch.name || branch.code || '' : '',
    status: PURCHASE_ORDER_STATUS.DRAFT,
    isUrgent: false,
    notes: notes || '',
    createdBy: actorSnapshot(actor),
  });
  await order.save({ session });
  const expectedDelivery = resolveExpectedDelivery(expectedDeliveryDate, lines);
  const savedLines = await writeLines(order, lines, products, {
    session,
    placed: false,
    orderedAt: null,
    demandNotices: [],
    expectedDelivery,
  });
  applyProgress(order, savedLines);
  await order.save({ session });
  return { order: order.toObject(), lines: savedLines };
}

export async function updateOrder(id, input, actor, request = null) {
  const existing = await PurchaseOrder.findById(id).lean();
  if (!existing) throw new PurchasingError('Order not found', { status: 404, code: 'NOT_FOUND' });
  assertEditable(existing);

  const partyChanges = input.partyId && String(input.partyId) !== String(existing.partyId);
  const party = partyChanges
    ? await loadParty(input.partyId)
    : await loadParty(existing.partyId, { allowInactive: true });

  const branchId = input.branchId !== undefined ? input.branchId : existing.branchId;
  const branchChanges = input.branchId !== undefined && String(input.branchId || '') !== String(existing.branchId || '');
  const branch = branchId ? await loadBranch(branchId) : null;

  let products = null;
  if (input.lines) products = await loadProducts(input.lines.map((line) => line.productId));

  const saved = await runInTransaction(async (session) => {
    const demandNotices = [];
    const order = await PurchaseOrder.findById(id).session(session);
    assertEditable(order);

    if (partyChanges) order.set(partySnapshot(party));
    if (input.branchId !== undefined) {
      order.branchId = branch?._id || null;
      order.branchName = branch ? branch.name || branch.code || '' : '';
    }
    if (input.notes !== undefined) order.notes = input.notes;
    if (input.isUrgent !== undefined) order.isUrgent = Boolean(input.isUrgent);

    let commercial = partyChanges || branchChanges;
    const expectedDelivery =
      input.expectedDeliveryDate !== undefined
        ? resolveExpectedDelivery(input.expectedDeliveryDate, input.lines)
        : undefined;

    if (input.lines) {
      const current = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session).lean();
      const currentById = new Map(current.map((line) => [String(line._id), line]));
      if (current.length !== input.lines.length) commercial = true;
      for (const line of input.lines) {
        const priced = priceLine(line, products.get(String(line.productId)));
        const previous = line.id ? currentById.get(String(line.id)) : null;
        if (!previous || !sameCommercial(previous, priced)) commercial = true;
      }

      const wasPlaced = isPlaced(order.status);
      // Approved is already a decision. Changing the deal sends it back,
      // the same as changing an order that was placed with the supplier.
      const committed = wasPlaced || order.status === PURCHASE_ORDER_STATUS.APPROVED;
      if (committed && commercial) {
        order.status = PURCHASE_ORDER_STATUS.SUBMITTED;
      }
      const placed = isPlaced(order.status);
      if (!placed && order.status !== PURCHASE_ORDER_STATUS.DRAFT && (input.lines || []).length === 0) {
        throw new PurchasingError('An order waiting for approval needs at least one item', {
          status: 422,
          code: 'LINES_REQUIRED',
        });
      }
      /**
       * Prefer the header date from this save. If the client omitted it
       * (older callers), keep the order's current promise so a line-only
       * patch does not wipe deliveries.
       */
      const deliveryForLines =
        expectedDelivery !== undefined
          ? expectedDelivery
          : order.nextDeliveryDate
            ? new Date(order.nextDeliveryDate)
            : resolveExpectedDelivery(undefined, input.lines);
      const lines = await writeLines(order, input.lines, products, {
        session,
        placed,
        orderedAt: placed ? order.placedAt || order.approvedAt : null,
        demandNotices,
        expectedDelivery: deliveryForLines,
      });
      applyProgress(order, lines);
    } else if (expectedDelivery !== undefined) {
      /**
       * Date-only edit: move every line that has not been received. A date
       * change is not a commercial revision, so approval is not withdrawn.
       */
      await PurchaseOrderLine.updateMany(
        { purchaseOrderId: order._id },
        { $set: { nextDeliveryDate: expectedDelivery } },
        { session }
      );
      const lines = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session).lean();
      applyProgress(order, lines);
    } else if (partyChanges || branchChanges) {
      await PurchaseOrderLine.updateMany(
        { purchaseOrderId: order._id },
        { $set: { partyId: order.partyId, partyName: order.partyName } },
        { session }
      );
      if ((isPlaced(order.status) || order.status === PURCHASE_ORDER_STATUS.APPROVED) && commercial) {
        order.status = PURCHASE_ORDER_STATUS.SUBMITTED;
        await PurchaseOrderLine.updateMany(
          { purchaseOrderId: order._id },
          { $set: { isOpen: false, orderedAt: null } },
          { session }
        );
      }
      const lines = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session).lean();
      applyProgress(order, lines);
    }

    await order.save({ session });
    if (commercial && (isPlaced(existing.status) || partyChanges)) {
      await recomputeLastOrderedAt(existing.partyId, session);
      if (partyChanges) await recomputeLastOrderedAt(order.partyId, session);
    }
    const wasPlaced = isPlaced(existing.status);
    return {
      order: order.toObject(),
      commercial,
      wasPlaced,
      committed: wasPlaced || existing.status === PURCHASE_ORDER_STATUS.APPROVED,
      demandNotices,
    };
  });

  const action =
    saved.committed && saved.commercial ? 'purchase_order.revise' : 'purchase_order.update';
  await audit(actor, request, action, saved.order, {
    before: { status: existing.status, partyName: existing.partyName, lineCount: existing.lineCount },
  });
  await flushDemandNotices(saved.demandNotices);
  return getOrder(saved.order._id);
}

function assertStatus(order, expected, message) {
  if (order.status !== expected) {
    throw new PurchasingError(message, { status: 409, code: 'WRONG_STATUS' });
  }
}

export async function submitOrder(id, actor, request = null) {
  const existing = await PurchaseOrder.findById(id).lean();
  if (!existing) throw new PurchasingError('Order not found', { status: 404, code: 'NOT_FOUND' });
  assertStatus(existing, PURCHASE_ORDER_STATUS.DRAFT, 'Only a draft can be submitted');
  if (!existing.branchId) {
    throw new PurchasingError('Choose a branch to receive the goods into', {
      status: 422,
      code: 'BRANCH_REQUIRED',
    });
  }
  if (!existing.lineCount) {
    throw new PurchasingError('Add at least one item before submitting', {
      status: 422,
      code: 'LINES_REQUIRED',
    });
  }

  const saved = await runInTransaction(async (session) => {
    const order = await PurchaseOrder.findById(id).session(session);
    assertStatus(order, PURCHASE_ORDER_STATUS.DRAFT, 'Only a draft can be submitted');
    order.status = PURCHASE_ORDER_STATUS.SUBMITTED;
    order.submittedAt = new Date();
    order.submittedBy = actorSnapshot(actor);
    await order.save({ session });
    // The asked quantity is whatever is on the lines at submit. A later
    // approval may change orderQty; this one stays for the record.
    await PurchaseOrderLine.updateMany(
      { purchaseOrderId: order._id },
      [{ $set: { submittedOrderQty: '$orderQty' } }],
      { session }
    );
    return order.toObject();
  });

  await audit(actor, request, 'purchase_order.submit', saved);
  return getOrder(saved._id);
}

export async function sendBackOrder(id, comment, actor, request = null) {
  const text = String(comment || '').trim();
  if (!text) throw new PurchasingError('Say what needs to change', { status: 422, code: 'COMMENT_REQUIRED' });

  const saved = await runInTransaction(async (session) => {
    const order = await PurchaseOrder.findById(id).session(session);
    if (!order) throw new PurchasingError('Order not found', { status: 404, code: 'NOT_FOUND' });
    assertStatus(order, PURCHASE_ORDER_STATUS.SUBMITTED, 'Only an order waiting for approval can be sent back');
    order.status = PURCHASE_ORDER_STATUS.DRAFT;
    order.sendBackComment = text;
    order.sendBackAt = new Date();
    order.sendBackBy = actorSnapshot(actor);
    await order.save({ session });
    return order.toObject();
  });

  await audit(actor, request, 'purchase_order.send_back', saved, { comment: text });
  return getOrder(saved._id);
}

/**
 * Approval is the budget decision. It does not tell the supplier, so lines
 * stay out of price history and out of "on order" until someone places it.
 *
 * `adjustments` lets Super Admin raise or lower a line. The quantity the
 * buyer submitted stays on `submittedOrderQty`. Cutting a line releases the
 * request cover that no longer fits. Raising it does not pull in more of a
 * request; the extra is just what was approved to buy.
 */
export async function approveOrder(id, adjustments, actor, request = null) {
  const byLine = new Map((adjustments || []).map((row) => [String(row.id), row.orderQty]));

  const saved = await runInTransaction(async (session) => {
    const order = await PurchaseOrder.findById(id).session(session);
    if (!order) throw new PurchasingError('Order not found', { status: 404, code: 'NOT_FOUND' });
    assertStatus(order, PURCHASE_ORDER_STATUS.SUBMITTED, 'Only an order waiting for approval can be approved');
    if (!order.lineCount) {
      throw new PurchasingError('Add at least one item before approving', {
        status: 422,
        code: 'LINES_REQUIRED',
      });
    }

    const demandNotices = [];
    const lines = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session);
    for (const line of lines) {
      if (!line.submittedOrderQty) line.submittedOrderQty = line.orderQty;
      const nextQty = byLine.has(String(line._id)) ? byLine.get(String(line._id)) : line.orderQty;
      if (nextQty !== line.orderQty) {
        const priced = repriceStoredLine(line, nextQty);
        const shrink = line.orderedQty - priced.orderedQty;
        if (shrink > 0) {
          const released = releaseUnreceived(line.demandAllocations, shrink);
          line.demandAllocations = released.allocations;
          line.markModified('demandAllocations');
          if (released.deltas.length) {
            const notices = await applyAllocationDeltas(released.deltas, session, {
              reason: 'approve_qty',
              sourceId: order._id,
            });
            demandNotices.push(...notices);
          }
        }
        line.orderQty = priced.orderQty;
        line.orderedQty = priced.orderedQty;
        line.taxablePaise = priced.taxablePaise;
        line.gstPaise = priced.gstPaise;
        line.totalPaise = priced.totalPaise;
      }
      line.expectedQty = 0;
      line.isOpen = false;
      line.orderedAt = null;
      await line.save({ session });
    }

    order.status = PURCHASE_ORDER_STATUS.APPROVED;
    order.approvedAt = new Date();
    order.approvedBy = actorSnapshot(actor);
    order.placedAt = null;
    order.placedBy = null;
    applyProgress(order, lines);
    await order.save({ session });
    return { order: order.toObject(), demandNotices };
  });

  await audit(actor, request, 'purchase_order.approve', saved.order);
  await flushDemandNotices(saved.demandNotices);
  return getOrder(saved.order._id);
}

/**
 * Places an approved order with the supplier. This is the moment it counts
 * as on order and as a rate we paid. The person who clicks is recorded even
 * when that person is also the approver.
 */
export async function placeOrder(id, actor, request = null) {
  const saved = await runInTransaction(async (session) => {
    const order = await PurchaseOrder.findById(id).session(session);
    if (!order) throw new PurchasingError('Order not found', { status: 404, code: 'NOT_FOUND' });
    assertStatus(order, PURCHASE_ORDER_STATUS.APPROVED, 'Only an approved order can be placed');

    const placedAt = new Date();
    order.status = PURCHASE_ORDER_STATUS.PLACED;
    order.placedAt = placedAt;
    order.placedBy = actorSnapshot(actor);
    await order.save({ session });

    const lines = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session);
    for (const line of lines) {
      const expectedQty = stillExpected(line);
      line.expectedQty = expectedQty;
      line.isOpen = expectedQty > 0;
      line.orderedAt = placedAt;
      await line.save({ session });
    }
    applyProgress(order, lines);
    await order.save({ session });
    /**
     * Catalog membership follows real buys: each line item is added to the
     * party's Products tab if missing. Existing terms are never overwritten.
     */
    await ensurePartyCatalogFromPlacedLines(order.partyId, lines, actor, session);
    await recomputeLastOrderedAt(order.partyId, session);
    return order.toObject();
  });

  await audit(actor, request, 'purchase_order.place', saved);
  return getOrder(saved._id);
}

function repriceStoredLine(line, orderQty) {
  const orderedQty = stockQtyFromOrder(orderQty, line.unitsPerOrderUnit);
  const perStock = ratePerStockUnitPaise(line.ratePerOrderUnitPaise, line.unitsPerOrderUnit);
  const amounts = lineAmounts({
    orderQty,
    ratePerOrderUnitPaise: line.ratePerOrderUnitPaise,
    gstPercent: line.gstPercent,
  });
  if (orderedQty === null || perStock === null || amounts === null) {
    throw new PurchasingError(`Check the quantity for ${line.productTitle || 'an item'}`, {
      status: 422,
      code: 'INVALID_LINE',
    });
  }
  return { orderQty, orderedQty, ratePerStockUnitPaise: perStock, ...amounts };
}

export async function cancelOrder(id, reason, actor, request = null) {
  const text = String(reason || '').trim();
  if (!text) throw new PurchasingError('Say why this order is cancelled', { status: 422, code: 'REASON_REQUIRED' });

  const saved = await runInTransaction(async (session) => {
    const order = await PurchaseOrder.findById(id).session(session);
    if (!order) throw new PurchasingError('Order not found', { status: 404, code: 'NOT_FOUND' });
    if (!EDITABLE.has(order.status)) {
      throw new PurchasingError('This order can no longer be cancelled', { status: 409, code: 'LOCKED' });
    }
    if (Number(order.acceptedStockQty) > 0) {
      throw new PurchasingError('Goods have been received. Short-close the remaining quantity instead.', {
        status: 409,
        code: 'RECEIVED',
      });
    }
    const wasPlaced = isPlaced(order.status);
    order.status = PURCHASE_ORDER_STATUS.CANCELLED;
    order.cancelReason = text;
    order.cancelledAt = new Date();
    order.cancelledBy = actorSnapshot(actor);
    order.nextDeliveryDate = null;
    await order.save({ session });
    /**
     * Cancel is only allowed before the first receipt, so every cover on the
     * order is unreceived and goes back onto its request.
     */
    const lines = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session);
    const released = [];
    for (const line of lines) {
      released.push(...releaseAllAllocations(line.demandAllocations).deltas);
      line.isOpen = false;
      line.orderedAt = null;
      line.expectedQty = 0;
      line.demandAllocations = [];
      line.markModified('demandAllocations');
      await line.save({ session });
    }
    const demandNotices = await applyAllocationDeltas(released, session, {
      reason: 'cancel',
      sourceId: order._id,
    });
    if (wasPlaced) await recomputeLastOrderedAt(order.partyId, session);
    return { order: order.toObject(), demandNotices };
  });

  await audit(actor, request, 'purchase_order.cancel', saved.order, { comment: text });
  await flushDemandNotices(saved.demandNotices);
  return getOrder(saved.order._id);
}

/** The order page timeline. Read from the one audit log; nothing is copied. */
export async function listOrderTimeline(id) {
  const exists = await PurchaseOrder.exists({ _id: id });
  if (!exists) return null;
  return AuditLog.find({
    entityType: 'PurchaseOrder',
    entityId: new mongoose.Types.ObjectId(id),
  })
    .sort({ createdAt: -1 })
    .limit(50)
    .select('action actorRole metadata createdAt')
    .lean();
}
