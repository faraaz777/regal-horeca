import 'server-only';

import mongoose from 'mongoose';
import Category from '@/lib/models/Category';
import Product from '@/lib/models/Product';
import PurchaseDemand from '@/lib/models/PurchaseDemand';
import PurchaseOrderLine from '@/lib/models/PurchaseOrderLine';
import { logAudit } from '@/lib/server/audit/logAudit';
import { getStockTotalsForProduct, runInTransaction } from '@/lib/server/inventory/stockLedgerService';
import { flushDemandNotices } from '@/lib/server/purchasing/demandAllocation';
import { nextDocumentNumber } from '@/lib/server/purchasing/documentNumber';
import { PurchasingError, translateWriteError } from '@/lib/server/purchasing/errors';
import { createDraftInSession, getOrder } from '@/lib/server/purchasing/purchaseOrderService';
import { demandStatus } from '@/lib/shared/purchaseMath';
import { STOCK_UNITS } from '@/lib/shared/inventoryConstants';
import { hasPermission } from '@/lib/shared/permissions';
import {
  DEMAND_STATUS,
  DOCUMENT_PREFIX,
} from '@/lib/shared/purchasingConstants';

/**
 * Purchase Demand Service
 *
 * Responsible for:
 * - Raising a request to buy a quantity of an item
 * - Approve, hold, and reject while nothing is on an order
 * - Starting a draft order that covers only the quantity chosen
 * - Keeping requests for the same item separate. Super Admin sees repeats
 *   on the Notifications page (taskService), so they can be checked before
 *   anyone buys.
 *
 * Does NOT receive stock. Coverage lives on the order line. Cancelling,
 * short-closing, or returning without a replacement releases it from there.
 *
 * Sales and inventory can create requests. They see only their own.
 * Purchase sees every request. Starting an order requires order write,
 * which those two roles do not have.
 */

const COVERABLE = new Set([
  DEMAND_STATUS.OPEN,
  DEMAND_STATUS.APPROVED,
  DEMAND_STATUS.PARTLY_ORDERED,
]);

const STILL_OPEN = [
  DEMAND_STATUS.OPEN,
  DEMAND_STATUS.APPROVED,
  DEMAND_STATUS.ON_HOLD,
  DEMAND_STATUS.PARTLY_ORDERED,
  DEMAND_STATUS.ORDERED,
];

const ORDER_UNITS = new Set(STOCK_UNITS);

function seesAll(actor) {
  return hasPermission(actor?.role, 'purchasing:demands:read');
}

function actorSnapshot(actor) {
  return {
    userId: mongoose.isValidObjectId(actor?.userId) ? actor.userId : null,
    name: actor?.name || '',
    role: actor?.role || '',
  };
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function presentDemand(row, orders = []) {
  const allocated = Number(row.allocatedQty) || 0;
  return {
    id: String(row._id),
    demandNumber: row.demandNumber,
    productId: row.productId ? String(row.productId) : null,
    productTitle: row.productTitle || '',
    sku: row.sku || '',
    stockUnit: row.stockUnit || 'Pcs',
    brand: row.brand || '',
    departmentId: row.departmentId ? String(row.departmentId) : null,
    departmentName: row.departmentName || '',
    qty: Number(row.qty) || 0,
    allocatedQty: allocated,
    receivedQty: Number(row.receivedQty) || 0,
    remainingQty: Math.max(0, (Number(row.qty) || 0) - allocated),
    reason: row.reason || '',
    status: row.status,
    requesterName: row.requester?.name || '',
    requesterRole: row.requester?.role || '',
    reviewNote: row.reviewNote || '',
    reviewedAt: row.reviewedAt || null,
    createdAt: row.createdAt || null,
    orders,
  };
}

function ownFilter(actor) {
  if (!mongoose.isValidObjectId(actor?.userId)) return null;
  return { 'requester.userId': new mongoose.Types.ObjectId(actor.userId) };
}

async function auditDemand(actor, request, action, demand, comment = '') {
  await logAudit({
    actorId: actor?.userId,
    actorRole: actor?.role,
    action,
    entityType: 'PurchaseDemand',
    entityId: demand._id,
    after: { status: demand.status, qty: demand.qty, allocatedQty: demand.allocatedQty },
    metadata: {
      actorName: actor?.name || '',
      demandNumber: demand.demandNumber,
      comment,
    },
    request,
  });
}

export async function listDemands({ status = '', q = '', brand = '', departmentId = '', page = 1, limit = 50 }, actor) {
  const scope = seesAll(actor) ? {} : ownFilter(actor);
  if (!scope) return { items: [], total: 0, page, limit, byStatus: {} };

  const query = { ...scope };
  if (status) query.status = status;
  if (departmentId && mongoose.isValidObjectId(departmentId)) query.departmentId = departmentId;
  if (brand) query.brand = new RegExp(`^${escapeRegex(brand)}$`, 'i');
  const term = String(q || '').trim();
  if (term) query.searchText = new RegExp(escapeRegex(term), 'i');

  const [rows, total, counts] = await Promise.all([
    PurchaseDemand.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    PurchaseDemand.countDocuments(query),
    PurchaseDemand.aggregate([{ $match: scope }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);

  const byStatus = {};
  for (const row of counts) byStatus[row._id] = row.n;
  return { items: rows.map((row) => presentDemand(row)), total, page, limit, byStatus };
}

async function loadVisible(id, actor, session = null) {
  if (!mongoose.isValidObjectId(id)) return null;
  const query = PurchaseDemand.findById(id);
  if (session) query.session(session);
  const demand = await query;
  if (!demand) return null;
  if (!seesAll(actor)) {
    const owner = ownFilter(actor);
    if (!owner || String(demand.requester?.userId || '') !== String(owner['requester.userId'])) return null;
  }
  return demand;
}

async function linkedOrders(demandId) {
  const lines = await PurchaseOrderLine.find({ 'demandAllocations.demandId': demandId })
    .select('purchaseOrderId poNumber partyName demandAllocations')
    .limit(20)
    .lean();
  return lines.map((line) => {
    const cover = (line.demandAllocations || []).find((row) => String(row.demandId) === String(demandId));
    return {
      id: String(line.purchaseOrderId),
      poNumber: line.poNumber || '',
      partyName: line.partyName || '',
      qty: Number(cover?.qty) || 0,
    };
  });
}

export async function getDemand(id, actor) {
  const demand = await loadVisible(id, actor);
  if (!demand) return null;
  return presentDemand(demand.toObject(), await linkedOrders(demand._id));
}

/**
 * On hand and what is already asked or on the way, shown before a second
 * request is saved. Sales may call this without inventory access: it is
 * the context for a request, not an inventory screen.
 */
export async function getDemandContext(productId) {
  if (!mongoose.isValidObjectId(productId)) {
    throw new PurchasingError('Choose an item', { status: 422, code: 'PRODUCT_REQUIRED' });
  }
  const product = await Product.findById(productId).select('title deletedAt productType').lean();
  if (!product || product.deletedAt || product.productType === 'parent') {
    throw new PurchasingError('That item is not available to request', { status: 422, code: 'PRODUCT_NOT_FOUND' });
  }

  const [totals, onOrderRows, others] = await Promise.all([
    getStockTotalsForProduct(productId),
    /**
     * On order matches the reorder list: still expected on open lines plus
     * received goods waiting for a rack. Both are "not stock yet".
     */
    PurchaseOrderLine.aggregate([
      {
        $match: {
          productId: new mongoose.Types.ObjectId(productId),
          $or: [{ isOpen: true }, { waitingQty: { $gt: 0 } }],
        },
      },
      {
        $group: {
          _id: null,
          qty: {
            $sum: { $add: [{ $cond: ['$isOpen', '$expectedQty', 0] }, { $ifNull: ['$waitingQty', 0] }] },
          },
        },
      },
    ]),
    PurchaseDemand.find({ productId, status: { $in: STILL_OPEN } })
      .sort({ createdAt: -1 })
      .limit(20)
      .select('demandNumber qty allocatedQty status requester stockUnit createdAt')
      .lean(),
  ]);

  return {
    onHand: totals.sellableQty || 0,
    onOrder: onOrderRows[0]?.qty || 0,
    requests: others.map((row) => ({
      id: String(row._id),
      demandNumber: row.demandNumber,
      qty: row.qty,
      allocatedQty: row.allocatedQty || 0,
      status: row.status,
      requesterName: row.requester?.name || '',
      requesterRole: row.requester?.role || '',
      stockUnit: row.stockUnit || 'Pcs',
      createdAt: row.createdAt,
    })),
  };
}

export async function createDemand(input, actor, request = null) {
  let product = null;
  let departmentName = String(input.departmentName || '').trim();
  let departmentId = null;
  if (input.productId) {
    product = await Product.findById(input.productId)
      .select('title sku stockUnit brand departmentId productType deletedAt')
      .lean();
    if (!product || product.deletedAt || product.productType === 'parent') {
      throw new PurchasingError('That item is not available to request', {
        status: 422,
        code: 'PRODUCT_NOT_FOUND',
      });
    }
    if (product.departmentId) {
      const department = await Category.findById(product.departmentId).select('name').lean();
      departmentId = product.departmentId;
      departmentName = department?.name || '';
    } else {
      departmentName = '';
    }
  }

  const title = product ? product.title || 'Item' : String(input.productTitle || '').trim();
  if (!title) {
    throw new PurchasingError('Name the item, or pick one from the catalog', {
      status: 422,
      code: 'TITLE_REQUIRED',
    });
  }

  const saved = await runInTransaction(async (session) => {
    const demandNumber = await nextDocumentNumber(DOCUMENT_PREFIX.DEMAND, { session });
    const requester = actorSnapshot(actor);
    const demand = new PurchaseDemand({
      demandNumber,
      productId: product?._id || null,
      productTitle: title,
      sku: product?.sku || '',
      stockUnit: product?.stockUnit || 'Pcs',
      brand: product ? product.brand || '' : String(input.brand || '').trim(),
      departmentId,
      departmentName,
      qty: input.qty,
      reason: input.reason || '',
      status: DEMAND_STATUS.OPEN,
      requester,
      searchText: [
        demandNumber,
        title,
        product?.sku || '',
        product ? product.brand || '' : input.brand,
        departmentName,
        requester.name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase(),
    });
    await demand.save({ session });
    return demand.toObject();
  }).catch((error) => {
    throw translateWriteError(error, 'Could not assign a request number. Save again.');
  });

  await auditDemand(actor, request, 'demand.create', saved);
  /**
   * The same item requested twice is not written as a notification row. The
   * Notifications page finds it live (taskService), so it goes away once the
   * requests are ordered instead of staying behind as a stale notice.
   */
  return presentDemand(saved);
}

export async function reviewDemand(id, { action, note }, actor, request = null) {
  const text = String(note || '').trim();
  const saved = await runInTransaction(async (session) => {
    const demand = await loadVisible(id, actor, session);
    if (!demand) throw new PurchasingError('Request not found', { status: 404, code: 'NOT_FOUND' });
    if (Number(demand.allocatedQty) > 0 && action !== 'approve') {
      throw new PurchasingError('This request is already on an order. Close that quantity there first.', {
        status: 409,
        code: 'ALREADY_ORDERED',
      });
    }

    if (action === 'approve') {
      if (![DEMAND_STATUS.OPEN, DEMAND_STATUS.ON_HOLD].includes(demand.status)) {
        throw new PurchasingError('Only an open or held request can be approved', {
          status: 409,
          code: 'WRONG_STATUS',
        });
      }
      demand.status = DEMAND_STATUS.APPROVED;
    } else if (action === 'hold') {
      if (!text) throw new PurchasingError('Say why this is on hold', { status: 422, code: 'NOTE_REQUIRED' });
      if (![DEMAND_STATUS.OPEN, DEMAND_STATUS.APPROVED].includes(demand.status)) {
        throw new PurchasingError('Only an open or approved request can be held', {
          status: 409,
          code: 'WRONG_STATUS',
        });
      }
      demand.status = DEMAND_STATUS.ON_HOLD;
    } else if (action === 'reject') {
      if (!text) throw new PurchasingError('Say why this is rejected', { status: 422, code: 'NOTE_REQUIRED' });
      if (![DEMAND_STATUS.OPEN, DEMAND_STATUS.APPROVED, DEMAND_STATUS.ON_HOLD].includes(demand.status)) {
        throw new PurchasingError('This request can no longer be rejected', {
          status: 409,
          code: 'WRONG_STATUS',
        });
      }
      demand.status = DEMAND_STATUS.REJECTED;
    } else {
      throw new PurchasingError('Unknown review', { status: 422, code: 'UNKNOWN_ACTION' });
    }

    if (text) demand.reviewNote = text;
    demand.reviewedBy = actorSnapshot(actor);
    demand.reviewedAt = new Date();
    await demand.save({ session });
    return demand.toObject();
  });

  await auditDemand(actor, request, `demand.${action}`, saved, text);
  return presentDemand(saved, await linkedOrders(saved._id));
}

/**
 * One draft for the quantities picked, even when they come from several
 * requests. The same item is one line. The order and the cover commit
 * together, so two buyers cannot cover the same remaining quantity.
 */
export async function startOrderFromDemands(input, actor, request = null) {
  const seen = new Set();
  for (const line of input.lines) {
    if (seen.has(line.demandId)) {
      throw new PurchasingError('The same request is listed twice', { status: 422, code: 'DUPLICATE_DEMAND' });
    }
    seen.add(line.demandId);
  }

  const saved = await runInTransaction(async (session) => {
    const demands = await PurchaseDemand.find({ _id: { $in: input.lines.map((line) => line.demandId) } }).session(session);
    const byId = new Map(demands.map((row) => [String(row._id), row]));
    const grouped = new Map();

    for (const line of input.lines) {
      const demand = byId.get(line.demandId);
      if (!demand) throw new PurchasingError('One of the requests was not found', { status: 404, code: 'NOT_FOUND' });
      if (!demand.productId) {
        throw new PurchasingError(
          `${demand.demandNumber} is not in the catalog yet. Add the item before ordering it.`,
          { status: 422, code: 'FREE_TEXT' }
        );
      }
      if (!COVERABLE.has(demand.status)) {
        throw new PurchasingError(`${demand.demandNumber} cannot be ordered while it is ${demand.status.replaceAll('_', ' ')}.`, {
          status: 409,
          code: 'WRONG_STATUS',
        });
      }
      const remaining = Number(demand.qty) - Number(demand.allocatedQty);
      if (line.qty > remaining) {
        throw new PurchasingError(
          `${demand.demandNumber} only has ${Math.max(0, remaining)} ${demand.stockUnit || 'Pcs'} left to order.`,
          { status: 409, code: 'OVER_COVER' }
        );
      }
      const key = String(demand.productId);
      const bucket = grouped.get(key) || { productId: demand.productId, stockUnit: demand.stockUnit || 'Pcs', covers: [] };
      bucket.covers.push({ demand, qty: line.qty });
      grouped.set(key, bucket);
    }

    const productIds = [...grouped.keys()].map((id) => new mongoose.Types.ObjectId(id));
    const history = productIds.length
      ? await PurchaseOrderLine.aggregate([
          { $match: { productId: { $in: productIds }, orderedAt: { $ne: null } } },
          { $sort: { orderedAt: -1 } },
          { $group: { _id: '$productId', rate: { $first: '$ratePerStockUnitPaise' } } },
        ]).session(session)
      : [];
    const rateByProduct = new Map(history.map((row) => [String(row._id), Number(row.rate) || 0]));

    const numbers = [];
    const draftLines = [];
    for (const bucket of grouped.values()) {
      const orderQty = bucket.covers.reduce((sum, cover) => sum + cover.qty, 0);
      if (!ORDER_UNITS.has(bucket.stockUnit)) {
        throw new PurchasingError(`${bucket.stockUnit} cannot be used as an order unit.`, {
          status: 422,
          code: 'UNIT',
        });
      }
      for (const cover of bucket.covers) numbers.push(cover.demand.demandNumber);
      draftLines.push({
        productId: String(bucket.productId),
        orderUnit: bucket.stockUnit,
        unitsPerOrderUnit: 1,
        orderQty,
        rateRupees: (rateByProduct.get(String(bucket.productId)) || 0) / 100,
        deliveryDate: null,
      });
    }

    const draft = await createDraftInSession({
      partyId: input.partyId,
      branchId: input.branchId,
      notes: `Started from ${numbers.join(', ')}`.slice(0, 2000),
      lines: draftLines,
      actor,
      session,
    });

    const lineByProduct = new Map(draft.lines.map((line) => [String(line.productId), line]));
    const notices = [];
    for (const bucket of grouped.values()) {
      const line = lineByProduct.get(String(bucket.productId));
      if (!line) {
        throw new PurchasingError('The draft line for an item was not saved', { status: 500, code: 'LINE_MISSING' });
      }
      await PurchaseOrderLine.updateOne(
        { _id: line._id },
        {
          $set: {
            demandAllocations: bucket.covers.map((cover) => ({
              demandId: cover.demand._id,
              demandNumber: cover.demand.demandNumber,
              qty: cover.qty,
              receivedQty: 0,
            })),
          },
        },
        { session }
      );
      for (const cover of bucket.covers) {
        const demand = cover.demand;
        const floor = demand.status === DEMAND_STATUS.OPEN ? DEMAND_STATUS.APPROVED : demand.status;
        demand.allocatedQty = Number(demand.allocatedQty) + cover.qty;
        demand.status = demandStatus({
          status: floor,
          qty: demand.qty,
          allocatedQty: demand.allocatedQty,
          receivedQty: demand.receivedQty,
        });
        await demand.save({ session });
      }
    }

    return { order: draft.order, notices };
  }).catch((error) => {
    throw translateWriteError(error, 'Could not start the order. Try again.');
  });

  await logAudit({
    actorId: actor?.userId,
    actorRole: actor?.role,
    action: 'purchase_order.create',
    entityType: 'PurchaseOrder',
    entityId: saved.order._id,
    after: { status: saved.order.status, partyName: saved.order.partyName },
    metadata: {
      actorName: actor?.name || '',
      poNumber: saved.order.poNumber,
      comment: 'Started from purchase requests',
    },
    request,
  });
  await flushDemandNotices(saved.notices);
  return getOrder(saved.order._id);
}
