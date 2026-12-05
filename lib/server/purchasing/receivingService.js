import 'server-only';

import mongoose from 'mongoose';
import GoodsReceipt from '@/lib/models/GoodsReceipt';
import PurchaseOrder from '@/lib/models/PurchaseOrder';
import PurchaseOrderLine from '@/lib/models/PurchaseOrderLine';
import PurchaseReturn from '@/lib/models/PurchaseReturn';
import Stock from '@/lib/models/Stock';
import { logAudit } from '@/lib/server/audit/logAudit';
import {
  validateMinusStockLocation,
  validateNewStockLocation,
  buildLocationIndexMaps,
} from '@/lib/server/inventory/locationSelectService';
import { applyStockDelta, runInTransaction } from '@/lib/server/inventory/stockLedgerService';
import { applyAllocationDeltas, flushDemandNotices } from '@/lib/server/purchasing/demandAllocation';
import { nextDocumentNumber } from '@/lib/server/purchasing/documentNumber';
import { PurchasingError, translateWriteError } from '@/lib/server/purchasing/errors';
import { backfillLegacyPlaced, getOrder } from '@/lib/server/purchasing/purchaseOrderService';
import { formatBranchFloorRackPath } from '@/lib/shared/locationDisplay';
import {
  applyAcceptance,
  earliestDeliveryDate,
  heldOnRacksQty,
  isLineOpen,
  parseCalendarDate,
  releaseReturn,
  releaseUnreceived,
  rollupLines,
  statusFromReceipts,
  stillExpected,
  waitingQty,
} from '@/lib/shared/purchaseMath';
import { DOCUMENT_PREFIX, PURCHASE_ORDER_STATUS, RECEIVABLE_ORDER_STATUSES } from '@/lib/shared/purchasingConstants';

/**
 * Receiving Service
 *
 * Responsible for:
 * - Posting a goods receipt (what arrived, not where it is stored)
 * - Recording rejected pieces without treating them as received
 * - Returning goods, with or without a replacement still expected
 * - Short-closing quantity that will not arrive
 * - Moving a delivery date
 *
 * Does NOT approve orders or edit commercial terms. Stock is adjusted by
 * the delta of this receipt, not by replaying the product's ledger.
 *
 * A receipt never touches stock and never asks for a rack. It records what
 * arrived; the goods wait in receiving (line.waitingQty) until inventory puts
 * them on a rack, which is putAwayService. A return of waiting goods moves no
 * stock, because none was ever added. A return of put-away goods takes them
 * off a rack.
 *
 * line.takenQty is what sits on racks because of the line. A line with no
 * value was received before this split, when receipts stocked directly.
 *
 * Accepted goods fill requirement covers in order. A short-close frees
 * cover that never arrived. A return without a replacement puts that
 * quantity back on the request; a replacement keeps the cover.
 *
 * A repeated submit with the same clientRequestId returns the first document.
 * The purchase rate is not copied onto the stock ledger: the movements page
 * is visible without purchasing:rates:read, and the rate already lives on the
 * order line.
 *
 * Reopening a purchase requirement after a short-close or a return without
 * replacement waits until requirements exist. The quantities are recorded now.
 */

/** Same list the Receive button and page use. See RECEIVABLE_ORDER_STATUSES. */
const RECEIPT_STATUSES = new Set(RECEIVABLE_ORDER_STATUSES);

const RETURN_STATUSES = new Set([
  PURCHASE_ORDER_STATUS.PLACED,
  PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED,
  PURCHASE_ORDER_STATUS.CLOSED,
]);

const OPEN_STATUSES = new Set([
  PURCHASE_ORDER_STATUS.PLACED,
  PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED,
  PURCHASE_ORDER_STATUS.CLOSED,
]);

export function actorSnapshot(actor) {
  return {
    userId: mongoose.isValidObjectId(actor?.userId) ? actor.userId : null,
    name: actor?.name || '',
  };
}

export function requirePerformer(actor) {
  if (!mongoose.isValidObjectId(actor?.userId)) {
    throw new PurchasingError('Sign in before posting stock.', {
      status: 422,
      code: 'ACTOR_REQUIRED',
    });
  }
  return actor.userId;
}

export function duplicateRequest(error) {
  return error?.code === 11000 && Boolean(error.keyPattern?.clientRequestId);
}

export async function auditOrder(actor, request, action, order, comment) {
  await logAudit({
    actorId: actor?.userId,
    actorRole: actor?.role,
    action,
    entityType: 'PurchaseOrder',
    entityId: order._id,
    after: { status: order.status, poNumber: order.poNumber },
    metadata: {
      actorName: actor?.name || '',
      poNumber: order.poNumber,
      comment: comment || '',
    },
    request,
  });
}

/**
 * Recompute expected quantity, open flag, header progress, and status from
 * the line quantities. Called after every receipt, return, and short-close
 * so the list, the calendar, and the order page read one stored result.
 */
async function refreshProgress(order, session) {
  const lines = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session);
  const snapshot = lines.map((line) => ({
    orderedQty: line.orderedQty,
    acceptedQty: line.acceptedQty,
    replacementQty: line.replacementQty,
    shortClosedQty: line.shortClosedQty,
  }));

  if (OPEN_STATUSES.has(order.status)) {
    order.status = statusFromReceipts(snapshot);
  }

  /**
   * Open means "placed or partly received, and still owed something".
   * The rule lives in isLineOpen so this write and the receiving screens agree.
   * A placed order with nothing received yet must stay open here, otherwise a
   * short-close would drop its lines off the delivery calendar and the reorder
   * "on order" figure until the first receipt.
   */
  for (const line of lines) {
    line.expectedQty = stillExpected(line);
    line.isOpen = isLineOpen(order.status, line);
    line.waitingQty = waitingQty(line);
    await line.save({ session });
  }

  const lean = lines.map((line) => line.toObject());
  const totals = rollupLines(lean);
  order.acceptedStockQty = totals.acceptedStockQty;
  order.returnedStockQty = totals.returnedStockQty;
  order.orderedStockQty = totals.orderedStockQty;
  order.lineCount = totals.lineCount;
  order.nextDeliveryDate = earliestDeliveryDate(lean, { onlyOpen: true });
  await order.save({ session });
  return order;
}

function mergePlacements(placements) {
  const merged = new Map();
  for (const placement of placements || []) {
    const key = String(placement.locationId);
    merged.set(key, (merged.get(key) || 0) + Number(placement.qty || 0));
  }
  return [...merged.entries()].map(([locationId, qty]) => ({ locationId, qty }));
}

async function loadOpenOrder(id, session, allowed, message) {
  const order = await PurchaseOrder.findById(id).session(session);
  if (!order) throw new PurchasingError('Order not found', { status: 404, code: 'NOT_FOUND' });
  if (!allowed.has(order.status)) {
    throw new PurchasingError(message, { status: 409, code: 'WRONG_STATUS' });
  }
  if (!order.branchId) {
    throw new PurchasingError('Choose a branch to receive the goods into', {
      status: 422,
      code: 'BRANCH_REQUIRED',
    });
  }
  return order;
}

async function checkedLocation(validate, locationId) {
  try {
    return await validate(locationId);
  } catch (error) {
    if (error instanceof PurchasingError) throw error;
    throw new PurchasingError(error?.message || 'That rack cannot be used', {
      status: 422,
      code: 'LOCATION',
    });
  }
}

/**
 * Check every rack and merge repeats. Goods must go to a rack in the order's
 * branch: the order says which branch the goods arrived at, and a rack in
 * another branch would move stock between branches without a transfer.
 * Used by put-away, the only place bought goods get a rack.
 */
export async function checkPlacements(order, line, placements) {
  const merged = mergePlacements(placements);
  const placed = [];
  let sum = 0;
  for (const placement of merged) {
    const selection = await checkedLocation(validateNewStockLocation, placement.locationId);
    if (String(selection.branchId) !== String(order.branchId)) {
      throw new PurchasingError(
        `Place ${line.productTitle} at ${order.branchName || 'the order branch'}. That rack is in another branch.`,
        { status: 422, code: 'WRONG_BRANCH' }
      );
    }
    sum += placement.qty;
    placed.push({
      locationId: placement.locationId,
      locationPath: selection.displayPath || '',
      qty: placement.qty,
      cascade: selection,
    });
  }
  return { placed, sum };
}

export async function postReceipt(orderId, input, actor, request = null) {
  const requestId = String(input.clientRequestId || '').trim();

  const prior = await GoodsReceipt.findOne({ clientRequestId: requestId }).lean();
  if (prior) return { receipt: prior, replayed: true };
  requirePerformer(actor);
  await backfillLegacyPlaced();

  let posted;
  try {
    posted = await runInTransaction(async (session) => {
      const demandNotices = [];
      const again = await GoodsReceipt.findOne({ clientRequestId: requestId }).session(session).lean();
      if (again) return { receipt: again, replayed: true, demandNotices };

      const order = await loadOpenOrder(
        orderId,
        session,
        RECEIPT_STATUSES,
        'Only a placed order with something still expected can be received'
      );
      const existing = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session);
      const byId = new Map(existing.map((line) => [String(line._id), line]));
      const seen = new Set();
      const prepared = [];

      for (const row of input.lines || []) {
        const acceptedQty = Number(row.acceptedQty) || 0;
        const rejectedQty = Number(row.rejectedQty) || 0;
        if (acceptedQty === 0 && rejectedQty === 0) continue;
        const key = String(row.lineId);
        if (seen.has(key)) {
          throw new PurchasingError('This item is listed twice on the receipt', {
            status: 422,
            code: 'DUPLICATE_LINE',
          });
        }
        seen.add(key);
        const line = byId.get(key);
        if (!line) {
          throw new PurchasingError('One of the lines is not on this order', {
            status: 422,
            code: 'LINE_NOT_FOUND',
          });
        }
        const expected = stillExpected(line);
        /**
         * Good + damaged share the still-due pool for this delivery.
         * Rejected pieces still do not close stillExpected on the line —
         * they only cannot exceed what could physically have arrived.
         */
        if (acceptedQty + rejectedQty > expected) {
          throw new PurchasingError(
            `Only ${expected} ${line.stockUnit || 'Pcs'} of ${line.productTitle} are still due.`,
            { status: 422, code: 'OVER_RECEIPT' }
          );
        }
        if (rejectedQty > 0 && !String(row.rejectReason || '').trim()) {
          throw new PurchasingError(`Say why ${line.productTitle} was damaged`, {
            status: 422,
            code: 'REASON_REQUIRED',
          });
        }
        prepared.push({ line, acceptedQty, rejectedQty, rejectReason: String(row.rejectReason || '').trim() });
      }

      if (!prepared.length) {
        throw new PurchasingError('Enter a quantity that arrived or was rejected', {
          status: 422,
          code: 'QTY_REQUIRED',
        });
      }

      const grnNumber = await nextDocumentNumber(DOCUMENT_PREFIX.GOODS_RECEIPT, { session });
      const receivedAt = new Date();
      const [receipt] = await GoodsReceipt.create(
        [
          {
            grnNumber,
            clientRequestId: requestId,
            purchaseOrderId: order._id,
            poNumber: order.poNumber,
            partyId: order.partyId,
            partyName: order.partyName,
            branchId: order.branchId,
            branchName: order.branchName,
            notes: input.notes || '',
            receivedBy: actorSnapshot(actor),
            receivedAt,
            lines: prepared.map((row) => ({
              purchaseOrderLineId: row.line._id,
              productId: row.line.productId,
              productTitle: row.line.productTitle,
              sku: row.line.sku,
              stockUnit: row.line.stockUnit,
              acceptedQty: row.acceptedQty,
              rejectedQty: row.rejectedQty,
              rejectReason: row.rejectReason,
            })),
          },
        ],
        { session }
      );

      for (const row of prepared) {
        /**
         * Fix a legacy line's "on racks" figure before accepted changes, while
         * accepted - returned still describes what was stocked at receipt.
         */
        if (row.line.takenQty === undefined || row.line.takenQty === null) {
          row.line.takenQty = heldOnRacksQty(row.line);
        }
        row.line.acceptedQty = Number(row.line.acceptedQty) + row.acceptedQty;
        row.line.rejectedQty = Number(row.line.rejectedQty) + row.rejectedQty;
        if (row.acceptedQty > 0) {
          const accepted = applyAcceptance(row.line.demandAllocations, row.acceptedQty);
          row.line.demandAllocations = accepted.allocations;
          row.line.markModified('demandAllocations');
          demandNotices.push(
            ...(await applyAllocationDeltas(accepted.deltas, session, {
              reason: 'receipt',
              sourceId: receipt._id,
            }))
          );
        }
        await row.line.save({ session });
      }

      await refreshProgress(order, session);
      return { receipt: receipt.toObject(), replayed: false, order: order.toObject(), summary: summarizeReceipt(prepared), demandNotices };
    });
  } catch (error) {
    if (duplicateRequest(error)) {
      const again = await GoodsReceipt.findOne({ clientRequestId: requestId }).lean();
      if (again) return { receipt: again, replayed: true };
    }
    if (error?.code === 'INSUFFICIENT_STOCK') {
      throw new PurchasingError('That rack does not have enough of this item.', {
        status: 422,
        code: 'INSUFFICIENT_STOCK',
      });
    }
    throw translateWriteError(error, 'This receipt was already posted.');
  }

  if (!posted.replayed) {
    await auditOrder(actor, request, 'purchase_order.receive', posted.order, `${posted.receipt.grnNumber}. ${posted.summary}`);
    await flushDemandNotices(posted.demandNotices);
  }
  return { receipt: posted.receipt, replayed: posted.replayed };
}

function summarizeReceipt(prepared) {
  const accepted = prepared.reduce((sum, row) => sum + row.acceptedQty, 0);
  const rejected = prepared.reduce((sum, row) => sum + row.rejectedQty, 0);
  const parts = [];
  if (accepted) parts.push(`${accepted} accepted`);
  if (rejected) parts.push(`${rejected} rejected`);
  return parts.join(', ');
}

export async function listReceipts(orderId, { page = 1, limit = 20 } = {}) {
  const exists = await PurchaseOrder.exists({ _id: orderId });
  if (!exists) return null;
  const filter = { purchaseOrderId: orderId };
  const [rows, total] = await Promise.all([
    GoodsReceipt.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    GoodsReceipt.countDocuments(filter),
  ]);
  return { rows, total };
}

export async function postReturn(orderId, input, actor, request = null) {
  const requestId = String(input.clientRequestId || '').trim();
  const prior = await PurchaseReturn.findOne({ clientRequestId: requestId }).lean();
  if (prior) return { row: prior, replayed: true };
  requirePerformer(actor);
  await backfillLegacyPlaced();

  let posted;
  try {
    posted = await runInTransaction(async (session) => {
      const demandNotices = [];
      const again = await PurchaseReturn.findOne({ clientRequestId: requestId }).session(session).lean();
      if (again) return { row: again, replayed: true, demandNotices };

      const order = await loadOpenOrder(
        orderId,
        session,
        RETURN_STATUSES,
        'Goods can be returned only on an order that was placed'
      );
      const line = await PurchaseOrderLine.findOne({
        _id: input.lineId,
        purchaseOrderId: order._id,
      }).session(session);
      if (!line) {
        throw new PurchasingError('That item is not on this order', { status: 422, code: 'LINE_NOT_FOUND' });
      }
      /**
       * Goods can leave from two places. Waiting in receiving: no stock was
       * ever added, so nothing is taken off a rack. On a rack: stock goes down
       * on the rack the user names. Asking for more than a place holds is an
       * error, not a split across both, so the ledger always says where
       * the goods really were.
       */
      const fromReceiving = Boolean(input.fromReceiving);
      const unit = line.stockUnit || 'Pcs';
      if (fromReceiving) {
        const waiting = waitingQty(line);
        if (input.qty > waiting) {
          throw new PurchasingError(
            `Only ${waiting} ${unit} of ${line.productTitle} are waiting in receiving.`,
            { status: 422, code: 'OVER_RETURN' }
          );
        }
      } else {
        const onRacks = heldOnRacksQty(line);
        if (input.qty > onRacks) {
          throw new PurchasingError(
            `Only ${onRacks} ${unit} of ${line.productTitle} are on racks to return.`,
            { status: 422, code: 'OVER_RETURN' }
          );
        }
        if (!input.locationId) {
          throw new PurchasingError('Choose the rack the goods leave from', {
            status: 422,
            code: 'LOCATION',
          });
        }
      }

      const selection = fromReceiving
        ? null
        : await checkedLocation(validateMinusStockLocation, input.locationId);
      const returnNumber = await nextDocumentNumber(DOCUMENT_PREFIX.PURCHASE_RETURN, { session });
      const returnedAt = new Date();
      const [row] = await PurchaseReturn.create(
        [
          {
            returnNumber,
            clientRequestId: requestId,
            purchaseOrderId: order._id,
            purchaseOrderLineId: line._id,
            poNumber: order.poNumber,
            partyId: order.partyId,
            partyName: order.partyName,
            productId: line.productId,
            productTitle: line.productTitle,
            sku: line.sku,
            stockUnit: line.stockUnit,
            qty: input.qty,
            source: fromReceiving ? 'receiving' : 'rack',
            locationId: fromReceiving ? null : input.locationId,
            locationPath: fromReceiving ? 'Receiving' : selection.displayPath || '',
            reason: input.reason,
            replacementExpected: Boolean(input.replacementExpected),
            returnedBy: actorSnapshot(actor),
            returnedAt,
          },
        ],
        { session }
      );

      /**
       * Fix a legacy line's "on racks" figure before returnedQty changes,
       * while accepted - returned still describes what was stocked at receipt.
       */
      if (line.takenQty === undefined || line.takenQty === null) {
        line.takenQty = heldOnRacksQty(line);
      }

      if (!fromReceiving) {
        try {
          await applyStockDelta(
            {
              productId: line.productId,
              locationId: input.locationId,
              type: 'purchase_return',
              statusBucket: 'sellable',
              qty: -input.qty,
              reason: 'purchase_return',
              remark: `${returnNumber}. ${input.reason}`,
              ref: order.poNumber,
              ratePaise: null,
              performedBy: actor.userId,
              sourceType: 'purchase_return',
              sourceId: row._id,
            },
            selection,
            session
          );
        } catch (error) {
          if (error?.code === 'INSUFFICIENT_STOCK') {
            throw new PurchasingError(
              `${line.productTitle} does not have enough stock on that rack to return ${input.qty}.`,
              { status: 422, code: 'INSUFFICIENT_STOCK' }
            );
          }
          throw error;
        }
        line.takenQty = Number(line.takenQty) - input.qty;
      }

      line.returnedQty = Number(line.returnedQty) + input.qty;
      if (input.replacementExpected) {
        line.replacementQty = Number(line.replacementQty) + input.qty;
      }
      const returned = releaseReturn(line.demandAllocations, input.qty, {
        replacementExpected: Boolean(input.replacementExpected),
      });
      line.demandAllocations = returned.allocations;
      line.markModified('demandAllocations');
      demandNotices.push(
        ...(await applyAllocationDeltas(returned.deltas, session, {
          reason: 'return',
          sourceId: row._id,
        }))
      );
      await line.save({ session });
      await refreshProgress(order, session);
      const note = input.replacementExpected
        ? `${returnNumber}. ${input.qty} ${line.stockUnit || 'Pcs'} of ${line.productTitle}, replacement expected`
        : `${returnNumber}. ${input.qty} ${line.stockUnit || 'Pcs'} of ${line.productTitle}, no replacement`;
      return { row: row.toObject(), replayed: false, order: order.toObject(), note, demandNotices };
    });
  } catch (error) {
    if (error instanceof PurchasingError) throw error;
    if (duplicateRequest(error)) {
      const again = await PurchaseReturn.findOne({ clientRequestId: requestId }).lean();
      if (again) return { row: again, replayed: true };
    }
    throw translateWriteError(error, 'This return was already posted.');
  }

  if (!posted.replayed) {
    await auditOrder(actor, request, 'purchase_order.return', posted.order, posted.note);
    await flushDemandNotices(posted.demandNotices);
  }
  return { row: posted.row, replayed: posted.replayed };
}

export async function listReturns(orderId, { page = 1, limit = 20 } = {}) {
  const exists = await PurchaseOrder.exists({ _id: orderId });
  if (!exists) return null;
  const filter = { purchaseOrderId: orderId };
  const [rows, total] = await Promise.all([
    PurchaseReturn.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    PurchaseReturn.countDocuments(filter),
  ]);
  return { rows, total };
}

/**
 * Racks that currently hold sellable stock of this item. The return form
 * offers these so the receiver picks the rack the goods leave. Capped because
 * one item spread across more racks than this is a locator problem, not a
 * return the form can present as a single list.
 */
export async function listSellableRacks(productId) {
  const rows = await Stock.find({
    productId,
    statusBucket: 'sellable',
    qty: { $gt: 0 },
  })
    .select('locationId qty')
    .sort({ qty: -1 })
    .limit(100)
    .lean();

  const byId = await buildLocationIndexMaps();
  return {
    racks: rows.map((row) => ({
      locationId: String(row.locationId),
      qty: row.qty,
      path: formatBranchFloorRackPath(row.locationId, byId) || 'Rack',
    })),
    truncated: rows.length === 100,
  };
}

export async function shortCloseLine(orderId, lineId, input, actor, request = null) {
  await backfillLegacyPlaced();
  const saved = await runInTransaction(async (session) => {
    const order = await loadOpenOrder(
      orderId,
      session,
      RECEIPT_STATUSES,
      'Short-close is only for an order that still expects goods'
    );
    const line = await PurchaseOrderLine.findOne({
      _id: lineId,
      purchaseOrderId: order._id,
    }).session(session);
    if (!line) throw new PurchasingError('That item is not on this order', { status: 422, code: 'LINE_NOT_FOUND' });
    const expected = stillExpected(line);
    if (input.qty > expected) {
      throw new PurchasingError(
        `Only ${expected} ${line.stockUnit || 'Pcs'} of ${line.productTitle} are still expected.`,
        { status: 422, code: 'OVER_CLOSE' }
      );
    }
    line.shortClosedQty = Number(line.shortClosedQty) + input.qty;
    const released = releaseUnreceived(line.demandAllocations, input.qty);
    line.demandAllocations = released.allocations;
    line.markModified('demandAllocations');
    const demandNotices = await applyAllocationDeltas(released.deltas, session, {
      reason: 'short_close',
      sourceId: line._id,
    });
    await line.save({ session });
    await refreshProgress(order, session);
    return {
      order: order.toObject(),
      note: `${input.qty} ${line.stockUnit || 'Pcs'} of ${line.productTitle} will not arrive. ${input.reason}`,
      demandNotices,
    };
  });

  await auditOrder(actor, request, 'purchase_order.short_close', saved.order, saved.note);
  await flushDemandNotices(saved.demandNotices);
  return getOrder(orderId);
}

export async function rescheduleLine(orderId, lineId, input, actor, request = null) {
  const nextDate = parseCalendarDate(input.deliveryDate);
  if (!nextDate) {
    throw new PurchasingError('Delivery date is not a real calendar date', {
      status: 422,
      code: 'INVALID_DATE',
    });
  }

  await backfillLegacyPlaced();
  const saved = await runInTransaction(async (session) => {
    const order = await loadOpenOrder(
      orderId,
      session,
      RECEIPT_STATUSES,
      'A delivery date can be moved only while the order still expects goods'
    );
    const line = await PurchaseOrderLine.findOne({
      _id: lineId,
      purchaseOrderId: order._id,
    }).session(session);
    if (!line) throw new PurchasingError('That item is not on this order', { status: 422, code: 'LINE_NOT_FOUND' });
    if (stillExpected(line) <= 0) {
      throw new PurchasingError(`${line.productTitle} is not expecting anything more.`, {
        status: 409,
        code: 'NOT_OPEN',
      });
    }
    const current = line.nextDeliveryDate ? new Date(line.nextDeliveryDate).getTime() : null;
    if (current === nextDate.getTime()) {
      throw new PurchasingError('That is already the delivery date.', { status: 422, code: 'SAME_DATE' });
    }
    if (!line.originalDeliveryDate) {
      line.originalDeliveryDate = line.nextDeliveryDate || nextDate;
    }
    line.nextDeliveryDate = nextDate;
    line.rescheduleCount = Number(line.rescheduleCount || 0) + 1;
    await line.save({ session });
    const lines = await PurchaseOrderLine.find({ purchaseOrderId: order._id }).session(session).lean();
    order.nextDeliveryDate = earliestDeliveryDate(lines, { onlyOpen: true });
    await order.save({ session });
    return {
      order: order.toObject(),
      note: `${line.productTitle} moved to ${input.deliveryDate}${input.reason ? `. ${input.reason}` : ''}`,
    };
  });

  await auditOrder(actor, request, 'purchase_order.reschedule', saved.order, saved.note);
  return getOrder(orderId);
}
