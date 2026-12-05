import 'server-only';

import PurchaseOrder from '@/lib/models/PurchaseOrder';
import PurchaseOrderLine from '@/lib/models/PurchaseOrderLine';
import PurchasePutAway from '@/lib/models/PurchasePutAway';
import Product from '@/lib/models/Product';
import { applyStockDelta, runInTransaction } from '@/lib/server/inventory/stockLedgerService';
import { nextDocumentNumber } from '@/lib/server/purchasing/documentNumber';
import { PurchasingError, translateWriteError } from '@/lib/server/purchasing/errors';
import {
  actorSnapshot,
  auditOrder,
  checkPlacements,
  duplicateRequest,
  requirePerformer,
} from '@/lib/server/purchasing/receivingService';
import { DOCUMENT_PREFIX } from '@/lib/shared/purchasingConstants';

/**
 * Put-Away Service
 *
 * Responsible for:
 * - Listing purchase goods that were received and are waiting for a rack
 * - Putting them on racks, which is the moment bought stock enters inventory
 * - Listing the put-aways recorded against one order
 *
 * Does NOT receive goods, return them, or touch order status. Receiving owns
 * "what arrived"; this owns "what is on a rack".
 *
 * Stock must change only together with the put-away record and the line's
 * taken quantity, in one transaction, so the waiting list and the ledger can
 * never disagree. The line is claimed with a conditional update on
 * waitingQty: two people putting the same goods away cannot both succeed.
 *
 * A repeated submit with the same clientRequestId returns the first put-away.
 */

/** Waiting list ceiling. Same reason as every list: never an unbounded read. */
const MAX_WAITING_LIMIT = 100;

/**
 * Lines with goods waiting, oldest first. Reads the stored waitingQty through
 * the partial index; product pictures come from one batched lookup, not one
 * query per row.
 */
export async function listWaiting({ page = 1, limit = 50 } = {}) {
  const pageSize = Math.min(Math.max(1, Number(limit) || 50), MAX_WAITING_LIMIT);
  const skip = (Math.max(1, Number(page) || 1) - 1) * pageSize;
  const filter = { waitingQty: { $gt: 0 } };

  const [lines, total] = await Promise.all([
    PurchaseOrderLine.find(filter)
      .select('purchaseOrderId poNumber partyName productId productTitle sku stockUnit waitingQty updatedAt')
      .sort({ updatedAt: 1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    PurchaseOrderLine.countDocuments(filter),
  ]);
  if (!lines.length) return { rows: [], total };

  const orderIds = [...new Set(lines.map((line) => String(line.purchaseOrderId)))];
  const productIds = [...new Set(lines.map((line) => String(line.productId)))];
  const [orders, products] = await Promise.all([
    PurchaseOrder.find({ _id: { $in: orderIds } })
      .select('branchId branchName')
      .lean(),
    Product.find({ _id: { $in: productIds } })
      .select('heroImage')
      .lean(),
  ]);
  const orderById = new Map(orders.map((order) => [String(order._id), order]));
  const imageById = new Map(products.map((product) => [String(product._id), product.heroImage || '']));

  return {
    total,
    rows: lines.map((line) => {
      const order = orderById.get(String(line.purchaseOrderId));
      return {
        ...line,
        branchId: order?.branchId || null,
        branchName: order?.branchName || '',
        image: imageById.get(String(line.productId)) || '',
      };
    }),
  };
}

export async function postPutAway(input, actor, request = null) {
  const requestId = String(input.clientRequestId || '').trim();
  const prior = await PurchasePutAway.findOne({ clientRequestId: requestId }).lean();
  if (prior) return { row: prior, replayed: true };
  requirePerformer(actor);

  let posted;
  try {
    posted = await runInTransaction(async (session) => {
      const again = await PurchasePutAway.findOne({ clientRequestId: requestId }).session(session).lean();
      if (again) return { row: again, replayed: true };

      const line = await PurchaseOrderLine.findById(input.lineId).session(session);
      if (!line) {
        throw new PurchasingError('That item is not on an order', { status: 404, code: 'LINE_NOT_FOUND' });
      }
      const order = await PurchaseOrder.findById(line.purchaseOrderId).session(session);
      if (!order?.branchId) {
        throw new PurchasingError('This order has no receiving branch', {
          status: 422,
          code: 'BRANCH_REQUIRED',
        });
      }

      const { placed, sum } = await checkPlacements(order, line, input.placements);
      if (!placed.length || sum < 1) {
        throw new PurchasingError('Choose a rack and a quantity', { status: 422, code: 'QTY_REQUIRED' });
      }

      /**
       * The claim. Matches only while at least `sum` is still waiting, so a
       * second put-away of the same goods, or one racing a return from
       * receiving, finds nothing and fails instead of stocking twice.
       */
      const claimed = await PurchaseOrderLine.findOneAndUpdate(
        { _id: line._id, waitingQty: { $gte: sum } },
        { $inc: { takenQty: sum, waitingQty: -sum } },
        { new: true, session }
      );
      if (!claimed) {
        const waiting = Number(line.waitingQty) || 0;
        throw new PurchasingError(
          `Only ${waiting} ${line.stockUnit || 'Pcs'} of ${line.productTitle} are waiting for a rack.`,
          { status: 409, code: 'NOT_WAITING' }
        );
      }

      const putAwayNumber = await nextDocumentNumber(DOCUMENT_PREFIX.PUT_AWAY, { session });
      const putAt = new Date();
      const [row] = await PurchasePutAway.create(
        [
          {
            putAwayNumber,
            clientRequestId: requestId,
            purchaseOrderId: order._id,
            purchaseOrderLineId: line._id,
            poNumber: order.poNumber,
            partyName: order.partyName,
            branchId: order.branchId,
            productId: line.productId,
            productTitle: line.productTitle,
            sku: line.sku,
            stockUnit: line.stockUnit,
            qty: sum,
            placements: placed.map((item) => ({
              locationId: item.locationId,
              locationPath: item.locationPath,
              qty: item.qty,
            })),
            putBy: actorSnapshot(actor),
            putAt,
          },
        ],
        { session }
      );

      for (const item of placed) {
        await applyStockDelta(
          {
            productId: line.productId,
            locationId: item.locationId,
            type: 'purchase_receipt',
            statusBucket: 'sellable',
            qty: item.qty,
            reason: 'purchase',
            remark: putAwayNumber,
            ref: order.poNumber,
            ratePaise: null,
            performedBy: actor.userId,
            sourceType: 'purchase_putaway',
            sourceId: row._id,
          },
          item.cascade,
          session
        );
      }

      return {
        row: row.toObject(),
        replayed: false,
        order: order.toObject(),
        note: `${putAwayNumber}. ${sum} ${line.stockUnit || 'Pcs'} of ${line.productTitle} put on racks`,
      };
    });
  } catch (error) {
    if (error instanceof PurchasingError) throw error;
    if (duplicateRequest(error)) {
      const again = await PurchasePutAway.findOne({ clientRequestId: requestId }).lean();
      if (again) return { row: again, replayed: true };
    }
    throw translateWriteError(error, 'This put-away was already posted.');
  }

  if (!posted.replayed) {
    await auditOrder(actor, request, 'purchase_order.put_away', posted.order, posted.note);
  }
  return { row: posted.row, replayed: posted.replayed };
}

export async function listPutAways(orderId, { page = 1, limit = 20 } = {}) {
  const exists = await PurchaseOrder.exists({ _id: orderId });
  if (!exists) return null;
  const filter = { purchaseOrderId: orderId };
  const [rows, total] = await Promise.all([
    PurchasePutAway.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    PurchasePutAway.countDocuments(filter),
  ]);
  return { rows, total };
}
