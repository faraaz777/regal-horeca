import 'server-only';

import mongoose from 'mongoose';
import Category from '@/lib/models/Category';
import InventoryRule from '@/lib/models/InventoryRule';
import Party from '@/lib/models/Party';
import PartyProduct from '@/lib/models/PartyProduct';
import Product from '@/lib/models/Product';
import PurchaseDemand from '@/lib/models/PurchaseDemand';
import PurchaseOrderLine from '@/lib/models/PurchaseOrderLine';
import Stock from '@/lib/models/Stock';
import { logAudit } from '@/lib/server/audit/logAudit';
import { runInTransaction } from '@/lib/server/inventory/stockLedgerService';
import { notifyPermission } from '@/lib/server/notifications/notificationService';
import { PurchasingError, translateWriteError } from '@/lib/server/purchasing/errors';
import { createDraftInSession, getOrder } from '@/lib/server/purchasing/purchaseOrderService';
import { STOCK_UNITS } from '@/lib/shared/inventoryConstants';
import {
  businessToday,
  formatCalendarDate,
  reorderPosition,
} from '@/lib/shared/purchaseMath';
import { NOTIFICATION_TYPE } from '@/lib/shared/purchasingConstants';

/**
 * Reorder Service
 *
 * Lists maintained items whose on-hand stock plus open purchase orders is
 * under the minimum saved on InventoryRule. It does not write a plan.
 * "Start order" opens a normal draft.
 *
 * On hand is the sellable stock snapshot (goods on racks). On order is the
 * quantity still expected on placed lines plus goods received and waiting for
 * a rack (see onOrderByProduct). Drafts do not count. Sales reservations already leave
 * the sellable bucket, so they are not subtracted again.
 *
 * Open requests are shown on the same rows as a priority ("someone asked
 * for this much"). They are not merged, and this list does not track receipts.
 * A requested item that is not below its minimum is still listed, so it can
 * be ordered from here.
 */

const ORDER_UNITS = new Set(STOCK_UNITS);
const CHUNK = 1000;

async function sumByProduct(Model, match, field, ids) {
  const totals = new Map();
  for (let index = 0; index < ids.length; index += CHUNK) {
    const slice = ids.slice(index, index + CHUNK);
    const rows = await Model.aggregate([
      { $match: { ...match, productId: { $in: slice } } },
      { $group: { _id: '$productId', qty: { $sum: `$${field}` } } },
    ]);
    for (const row of rows) totals.set(String(row._id), Number(row.qty) || 0);
  }
  return totals;
}

/**
 * On order = still coming from the supplier + received but not yet on a rack.
 *
 * Goods that arrived stay "on order" until inventory puts them on a rack,
 * because only then are they stock. Counting only still-expected quantity
 * would make an item look short for the days its goods sit in receiving,
 * and a buyer would order it again. Order status does not matter: a closed
 * order's goods still waiting for a rack count.
 *
 * Both figures are stored on the line, so this is two indexed sums.
 */
async function onOrderByProduct(ids) {
  const [expected, waiting] = await Promise.all([
    sumByProduct(PurchaseOrderLine, { isOpen: true }, 'expectedQty', ids),
    sumByProduct(PurchaseOrderLine, { waitingQty: { $gt: 0 } }, 'waitingQty', ids),
  ]);
  const totals = new Map(expected);
  for (const [key, qty] of waiting) totals.set(key, (totals.get(key) || 0) + qty);
  return totals;
}

/**
 * Maintained rules first (both floors above zero), then stock and open
 * lines for those products only. Below-minimum is not a single index,
 * because the two quantities live in other collections.
 */
async function loadBelowMinimum() {
  const rules = await InventoryRule.find({ minStock: { $gt: 0 }, maxStock: { $gt: 0 } })
    .select('productId minStock maxStock reorderQty deadStockMarked')
    .lean();
  if (!rules.length) return [];

  const ids = rules.map((rule) => rule.productId);
  const [onHand, onOrder] = await Promise.all([
    sumByProduct(Stock, { statusBucket: 'sellable', qty: { $gt: 0 } }, 'qty', ids),
    onOrderByProduct(ids),
  ]);

  const positionById = new Map();
  const belowIds = [];
  for (const rule of rules) {
    const key = String(rule.productId);
    const position = reorderPosition({
      minStock: rule.minStock,
      maxStock: rule.maxStock,
      reorderQty: rule.reorderQty,
      onHand: onHand.get(key) || 0,
      onOrder: onOrder.get(key) || 0,
    });
    if (!position.belowMinimum) continue;
    positionById.set(key, {
      ...position,
      minStock: Number(rule.minStock) || 0,
      maxStock: Number(rule.maxStock) || 0,
      deadStockMarked: Boolean(rule.deadStockMarked),
    });
    belowIds.push(rule.productId);
  }
  if (!belowIds.length) return [];

  const products = await Product.find({
    _id: { $in: belowIds },
    deletedAt: null,
    productType: { $ne: 'parent' },
  })
    .select('title sku brand stockUnit departmentId')
    .lean();

  const departmentIds = [...new Set(products.map((product) => product.departmentId).filter(Boolean))];
  const departments = departmentIds.length
    ? await Category.find({ _id: { $in: departmentIds } }).select('name').lean()
    : [];
  const departmentName = new Map(departments.map((row) => [String(row._id), row.name || '']));

  return products
    .map((product) => {
      const position = positionById.get(String(product._id));
      return {
        productId: String(product._id),
        productTitle: product.title || '',
        sku: product.sku || '',
        brand: product.brand || '',
        stockUnit: product.stockUnit || 'Pcs',
        departmentId: product.departmentId ? String(product.departmentId) : null,
        departmentName: product.departmentId ? departmentName.get(String(product.departmentId)) || '' : '',
        ...position,
      };
    })
    .sort((a, b) => b.shortfall - a.shortfall || a.productTitle.localeCompare(b.productTitle));
}

function presentRow(row, supplier) {
  return {
    productId: row.productId,
    productTitle: row.productTitle,
    sku: row.sku,
    brand: row.brand,
    stockUnit: row.stockUnit,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    onHand: row.onHand,
    onOrder: row.onOrder,
    minStock: row.minStock,
    maxStock: row.maxStock,
    savedReorderQty: row.savedReorderQty,
    toReachMax: row.toReachMax,
    suggestedQty: row.suggestedQty,
    shortfall: row.shortfall,
    deadStockMarked: row.deadStockMarked,
    requestedQty: row.requestedQty || 0,
    requestCount: row.requestCount || 0,
    priority: Boolean(row.priority),
    supplier,
  };
}

/** Outstanding ask per catalog item. Rejected and fully received rows are not a priority. */
const STILL_ASKED = ['open', 'approved', 'on_hold', 'partly_ordered', 'ordered'];

async function outstandingRequests() {
  const rows = await PurchaseDemand.aggregate([
    { $match: { productId: { $ne: null }, status: { $in: STILL_ASKED } } },
    {
      $group: {
        _id: '$productId',
        asked: { $sum: '$qty' },
        received: { $sum: '$receivedQty' },
        requests: { $sum: 1 },
      },
    },
  ]);
  const byProduct = new Map();
  for (const row of rows) {
    const requestedQty = Math.max(0, (Number(row.asked) || 0) - (Number(row.received) || 0));
    if (requestedQty <= 0) continue;
    byProduct.set(String(row._id), { requestedQty, requestCount: Number(row.requests) || 0 });
  }
  return byProduct;
}

/**
 * Requested items that are not already on the below-minimum list. Stock and
 * the rule are read so the row can sit next to the others. Suggested quantity
 * is the outstanding ask, because there is no shortfall to order instead.
 */
async function rowsForRequests(asked, alreadyListed) {
  const ids = [...asked.keys()].filter((id) => !alreadyListed.has(id)).map((id) => new mongoose.Types.ObjectId(id));
  if (!ids.length) return [];

  const [products, onHand, onOrder, rules] = await Promise.all([
    Product.find({ _id: { $in: ids }, deletedAt: null, productType: { $ne: 'parent' } })
      .select('title sku brand stockUnit departmentId')
      .lean(),
    sumByProduct(Stock, { statusBucket: 'sellable', qty: { $gt: 0 } }, 'qty', ids),
    onOrderByProduct(ids),
    InventoryRule.find({ productId: { $in: ids } }).select('productId minStock maxStock reorderQty deadStockMarked').lean(),
  ]);
  const ruleById = new Map(rules.map((rule) => [String(rule.productId), rule]));
  const departmentIds = [...new Set(products.map((product) => product.departmentId).filter(Boolean))];
  const departments = departmentIds.length
    ? await Category.find({ _id: { $in: departmentIds } }).select('name').lean()
    : [];
  const departmentName = new Map(departments.map((row) => [String(row._id), row.name || '']));

  return products.map((product) => {
    const key = String(product._id);
    const ask = asked.get(key);
    const rule = ruleById.get(key);
    return {
      productId: key,
      productTitle: product.title || '',
      sku: product.sku || '',
      brand: product.brand || '',
      stockUnit: product.stockUnit || 'Pcs',
      departmentId: product.departmentId ? String(product.departmentId) : null,
      departmentName: product.departmentId ? departmentName.get(String(product.departmentId)) || '' : '',
      onHand: onHand.get(key) || 0,
      onOrder: onOrder.get(key) || 0,
      minStock: Number(rule?.minStock) || 0,
      maxStock: Number(rule?.maxStock) || 0,
      savedReorderQty: Number(rule?.reorderQty) || 0,
      toReachMax: 0,
      suggestedQty: ask.requestedQty,
      shortfall: 0,
      deadStockMarked: Boolean(rule?.deadStockMarked),
      requestedQty: ask.requestedQty,
      requestCount: ask.requestCount,
      priority: true,
    };
  });
}

async function suppliersFor(rows, includeRates) {
  if (!rows.length) return new Map();
  const ids = rows.map((row) => new mongoose.Types.ObjectId(row.productId));
  const [preferred, last] = await Promise.all([
    PartyProduct.find({ productId: { $in: ids }, isPreferred: true }).select('productId partyId').lean(),
    PurchaseOrderLine.aggregate([
      { $match: { productId: { $in: ids }, orderedAt: { $ne: null } } },
      { $sort: { orderedAt: -1 } },
      {
        $group: {
          _id: '$productId',
          partyId: { $first: '$partyId' },
          partyName: { $first: '$partyName' },
          rate: { $first: '$ratePerStockUnitPaise' },
        },
      },
    ]),
  ]);

  const partyIds = preferred.map((row) => row.partyId);
  const parties = partyIds.length ? await Party.find({ _id: { $in: partyIds } }).select('name').lean() : [];
  const partyName = new Map(parties.map((party) => [String(party._id), party.name || '']));
  const preferredByProduct = new Map(preferred.map((row) => [String(row.productId), row]));
  const lastByProduct = new Map(last.map((row) => [String(row._id), row]));

  const suppliers = new Map();
  for (const row of rows) {
    const pref = preferredByProduct.get(row.productId);
    const latest = lastByProduct.get(row.productId);
    if (!pref && !latest) {
      suppliers.set(row.productId, null);
      continue;
    }
    suppliers.set(row.productId, {
      id: String(pref ? pref.partyId : latest.partyId),
      name: pref ? partyName.get(String(pref.partyId)) || '' : latest.partyName || '',
      source: pref ? 'preferred' : 'last',
      ratePerStockUnitPaise: includeRates && latest ? Number(latest.rate) || 0 : null,
    });
  }
  return suppliers;
}

/** Same rows the reorder list counts, including the drop of deleted and parent items. */
export async function countBelowMinimum() {
  const rows = await loadBelowMinimum();
  return rows.length;
}

export async function listReorder({ q = '', page = 1, limit = 50 } = {}, { includeRates = false } = {}) {
  const [below, asked] = await Promise.all([loadBelowMinimum(), outstandingRequests()]);
  const listed = new Set(below.map((row) => row.productId));
  const extras = await rowsForRequests(asked, listed);
  const rows = [
    ...below.map((row) => {
      const ask = asked.get(row.productId);
      return ask
        ? { ...row, ...ask, priority: true }
        : { ...row, requestedQty: 0, requestCount: 0, priority: false };
    }),
    ...extras,
  ].sort((a, b) => Number(b.priority) - Number(a.priority) || b.shortfall - a.shortfall || a.productTitle.localeCompare(b.productTitle));
  const term = String(q || '').trim().toLowerCase();
  const filtered = term
    ? rows.filter((row) =>
        `${row.productTitle} ${row.sku} ${row.brand} ${row.departmentName}`.toLowerCase().includes(term)
      )
    : rows;
  const start = (page - 1) * limit;
  const pageRows = filtered.slice(start, start + limit);
  const suppliers = await suppliersFor(pageRows, includeRates);
  return {
    items: pageRows.map((row) => presentRow(row, suppliers.get(row.productId) || null)),
    total: filtered.length,
    page,
    limit,
    belowMinimum: below.length,
  };
}

async function lastRates(productIds, partyId) {
  const match = {
    productId: { $in: productIds.map((id) => new mongoose.Types.ObjectId(id)) },
    orderedAt: { $ne: null },
  };
  if (partyId) match.partyId = new mongoose.Types.ObjectId(partyId);
  const rows = await PurchaseOrderLine.aggregate([
    { $match: match },
    { $sort: { orderedAt: -1 } },
    { $group: { _id: '$productId', rate: { $first: '$ratePerStockUnitPaise' } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), Number(row.rate) || 0]));
}

function deliveryDateFrom(today, leadTimeDays) {
  const days = Number(leadTimeDays) || 0;
  if (days <= 0) return null;
  const next = new Date(today.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return formatCalendarDate(next);
}

/**
 * One draft for the ticked items. Quantity defaults to the saved reorder
 * qty on the screen; the server accepts whatever the buyer sends.
 * A supplier minimum warns and does not block. Lead time sets the date.
 */
export async function startReorderOrder(input, actor, request = null) {
  const seen = new Set();
  for (const line of input.lines) {
    if (seen.has(line.productId)) {
      throw new PurchasingError('The same item is listed twice', { status: 422, code: 'DUPLICATE_LINE' });
    }
    seen.add(line.productId);
  }

  const products = await Product.find({ _id: { $in: input.lines.map((line) => line.productId) } })
    .select('title sku stockUnit productType deletedAt')
    .lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));
  for (const line of input.lines) {
    const product = byId.get(line.productId);
    if (!product || product.deletedAt || product.productType === 'parent') {
      throw new PurchasingError('One of the items is no longer available', {
        status: 422,
        code: 'PRODUCT_NOT_FOUND',
      });
    }
    if (!ORDER_UNITS.has(product.stockUnit || 'Pcs')) {
      throw new PurchasingError(`${product.stockUnit} cannot be used as an order unit.`, {
        status: 422,
        code: 'UNIT',
      });
    }
  }

  const terms = await PartyProduct.find({
    partyId: input.partyId,
    productId: { $in: input.lines.map((line) => line.productId) },
  })
    .select('productId minOrderQty unitsPerOrderUnit orderUnit leadTimeDays')
    .lean();
  const termsByProduct = new Map(terms.map((row) => [String(row.productId), row]));
  const warnings = [];
  for (const line of input.lines) {
    const term = termsByProduct.get(line.productId);
    if (!term || !term.minOrderQty) continue;
    const minimum = term.minOrderQty * (term.unitsPerOrderUnit || 1);
    if (line.qty < minimum) {
      const product = byId.get(line.productId);
      warnings.push(
        `${product?.title || 'An item'} is below this supplier's minimum of ${term.minOrderQty} ${term.orderUnit || 'Pcs'}.`
      );
    }
  }

  const [partyRates, anyRates] = await Promise.all([
    lastRates(input.lines.map((line) => line.productId), input.partyId),
    lastRates(input.lines.map((line) => line.productId), null),
  ]);
  const today = businessToday();
  /**
   * One order-level promise: the longest lead time among the chosen suppliers'
   * terms. Synced onto every line inside createDraftInSession.
   */
  let maxLead = 0;
  const draftLines = input.lines.map((line) => {
    const product = byId.get(line.productId);
    const term = termsByProduct.get(line.productId);
    const rate = partyRates.has(line.productId) ? partyRates.get(line.productId) : anyRates.get(line.productId) || 0;
    maxLead = Math.max(maxLead, Number(term?.leadTimeDays) || 0);
    return {
      productId: line.productId,
      orderUnit: product.stockUnit || 'Pcs',
      unitsPerOrderUnit: 1,
      orderQty: line.qty,
      rateRupees: rate / 100,
    };
  });

  const saved = await runInTransaction(async (session) =>
    createDraftInSession({
      partyId: input.partyId,
      branchId: input.branchId,
      notes: 'Started from the reorder list',
      expectedDeliveryDate: deliveryDateFrom(today, maxLead),
      lines: draftLines,
      actor,
      session,
    })
  ).catch((error) => {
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
      comment: 'Started from the reorder list',
    },
    request,
  });

  return { detail: await getOrder(saved.order._id), warnings };
}

/** One below-minimum notice per purchasing user per India day. */
export async function runReorderReminder({ now = new Date() } = {}) {
  const rows = await loadBelowMinimum();
  const todayKey = formatCalendarDate(businessToday(now));
  let created = 0;
  if (rows.length > 0) {
    const title = rows.length === 1 ? '1 item is below minimum' : `${rows.length} items are below minimum`;
    created = await notifyPermission({
      permission: 'purchasing:orders:read',
      type: NOTIFICATION_TYPE.BELOW_MINIMUM,
      title,
      body: 'On hand plus what is already on order is under the minimum.',
      link: '/admin/purchasing/reorder',
      dedupeKey: `reorder.below:${todayKey}`,
    });
  }
  return { today: todayKey, belowMinimum: rows.length, created };
}
