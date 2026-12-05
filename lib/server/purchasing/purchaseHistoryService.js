import 'server-only';

import mongoose from 'mongoose';
import PurchaseOrder from '@/lib/models/PurchaseOrder';
import PurchaseOrderLine from '@/lib/models/PurchaseOrderLine';
import { listPartiesForProduct, listPartyProducts } from '@/lib/server/purchasing/partyService';
import { toOrderLine, toOrderSummary } from '@/lib/server/purchasing/presenters';
import { PLACED_ORDER_STATUSES } from '@/lib/shared/purchaseMath';

/**
 * Purchase history
 *
 * Read from approved order lines. There is no rate table to keep in step:
 * latest, lowest, and average are aggregated when the panel opens.
 *
 * Rates are left out unless the caller has already checked purchasing:rates:read.
 */

function money(includeRates, value) {
  if (!includeRates || value === null || value === undefined) return null;
  return Math.round(Number(value));
}

/**
 * Who this item was bought from, the comparison rates, and who is marked as
 * dealing in it before any order exists.
 */
export async function getItemPurchasePanel(productId, { includeRates = false } = {}) {
  const match = {
    productId: new mongoose.Types.ObjectId(productId),
    orderedAt: { $ne: null },
  };

  const [dealers, recent, grouped] = await Promise.all([
    listPartiesForProduct(productId),
    PurchaseOrderLine.find(match)
      .sort({ orderedAt: -1 })
      .limit(20)
      .select(
        'purchaseOrderId poNumber partyId partyName orderQty orderUnit unitsPerOrderUnit orderedQty stockUnit acceptedQty orderedAt ratePerStockUnitPaise ratePerOrderUnitPaise'
      )
      .lean(),
    PurchaseOrderLine.aggregate([
      { $match: match },
      { $sort: { orderedAt: -1 } },
      {
        $group: {
          _id: '$partyId',
          partyName: { $first: '$partyName' },
          latestRatePaise: { $first: '$ratePerStockUnitPaise' },
          lowestRatePaise: { $min: '$ratePerStockUnitPaise' },
          averageRatePaise: { $avg: '$ratePerStockUnitPaise' },
          lastOrderedAt: { $first: '$orderedAt' },
          orders: { $sum: 1 },
        },
      },
      { $sort: { lastOrderedAt: -1 } },
    ]),
  ]);

  return {
    dealers,
    comparisons: grouped.map((row) => ({
      partyId: String(row._id),
      partyName: row.partyName || '',
      orders: row.orders,
      lastOrderedAt: row.lastOrderedAt ? new Date(row.lastOrderedAt).toISOString() : null,
      latestRatePaise: money(includeRates, row.latestRatePaise),
      lowestRatePaise: money(includeRates, row.lowestRatePaise),
      averageRatePaise: money(includeRates, row.averageRatePaise),
    })),
    recent: recent.map((line) => ({
      id: String(line._id),
      purchaseOrderId: String(line.purchaseOrderId),
      poNumber: line.poNumber || '',
      partyId: String(line.partyId),
      partyName: line.partyName || '',
      orderQty: line.orderQty || 0,
      orderUnit: line.orderUnit || 'Pcs',
      unitsPerOrderUnit: line.unitsPerOrderUnit || 1,
      orderedQty: line.orderedQty || 0,
      stockUnit: line.stockUnit || 'Pcs',
      acceptedQty: line.acceptedQty || 0,
      orderedAt: line.orderedAt ? new Date(line.orderedAt).toISOString() : null,
      ratePerOrderUnitPaise: money(includeRates, line.ratePerOrderUnitPaise),
      ratePerStockUnitPaise: money(includeRates, line.ratePerStockUnitPaise),
    })),
  };
}

/**
 * The party's item list with what we last paid for each item.
 *
 * Display only. The catalog row (PartyProduct) never stores a rate: the last
 * rate is read from the newest approved order line for that party and item, so
 * it cannot drift from the order it came from. Items never ordered from this
 * party have no last order and show nothing.
 *
 * The rate is in the unit that line was ordered in (cartons, dozens), which is
 * how the supplier quoted it. Date and PO number are not rates, so they come
 * back even for callers without the rates permission.
 *
 * One grouped read, covered by the partyId + productId + orderedAt index.
 */
export async function listPartyCatalog(partyId, { includeRates = false } = {}) {
  const links = await listPartyProducts(partyId);
  if (links.length === 0) return links;

  const latest = await PurchaseOrderLine.aggregate([
    {
      $match: {
        partyId: new mongoose.Types.ObjectId(partyId),
        productId: { $in: links.map((link) => new mongoose.Types.ObjectId(link.productId)) },
        orderedAt: { $ne: null },
      },
    },
    { $sort: { orderedAt: -1 } },
    {
      $group: {
        _id: '$productId',
        orderedAt: { $first: '$orderedAt' },
        poNumber: { $first: '$poNumber' },
        orderUnit: { $first: '$orderUnit' },
        ratePerOrderUnitPaise: { $first: '$ratePerOrderUnitPaise' },
      },
    },
  ]);
  const byProduct = new Map(latest.map((row) => [String(row._id), row]));

  return links.map((link) => {
    const last = byProduct.get(link.productId);
    return {
      ...link,
      lastOrderedAt: last?.orderedAt ? new Date(last.orderedAt).toISOString() : null,
      lastPoNumber: last?.poNumber || '',
      lastRateUnit: last?.orderUnit || '',
      lastRatePaise: last ? money(includeRates, last.ratePerOrderUnitPaise) : null,
    };
  });
}

/** Placed orders for one party. Drafts are not purchases yet. */
export async function listPartyPurchases(partyId, { page = 1, limit = 25, includeRates = false } = {}) {
  const query = { partyId, status: { $in: PLACED_ORDER_STATUSES } };
  const [rows, total] = await Promise.all([
    PurchaseOrder.find(query)
      .sort({ approvedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    PurchaseOrder.countDocuments(query),
  ]);
  return {
    items: rows.map((row) => toOrderSummary(row, { includeRates })),
    total,
    page,
    limit,
  };
}

/**
 * Sidebar for the party price board: one row per item this party has placed.
 * Rates use stock-unit paise so pack-size changes do not fake a price jump.
 */
export async function listPartyPriceItems(partyId, { includeRates = false } = {}) {
  const rows = await PurchaseOrderLine.aggregate([
    {
      $match: {
        partyId: new mongoose.Types.ObjectId(partyId),
        orderedAt: { $ne: null },
      },
    },
    { $sort: { orderedAt: -1 } },
    {
      $group: {
        _id: '$productId',
        productTitle: { $first: '$productTitle' },
        sku: { $first: '$sku' },
        stockUnit: { $first: '$stockUnit' },
        lastRatePaise: { $first: '$ratePerStockUnitPaise' },
        lastOrderedAt: { $first: '$orderedAt' },
        observations: { $sum: 1 },
      },
    },
    { $sort: { lastOrderedAt: -1 } },
  ]);

  return rows.map((row) => ({
    productId: String(row._id),
    productTitle: row.productTitle || '',
    sku: row.sku || '',
    stockUnit: row.stockUnit || 'Pcs',
    lastRatePaise: money(includeRates, row.lastRatePaise),
    lastOrderedAt: row.lastOrderedAt ? new Date(row.lastOrderedAt).toISOString() : null,
    observations: row.observations || 0,
  }));
}

/**
 * One item’s rate trail with this party — chronological points for the graph,
 * plus summary (current, previous, low, high, latest PO).
 */
export async function getPartyProductPriceHistory(partyId, productId, { includeRates = false } = {}) {
  const lines = await PurchaseOrderLine.find({
    partyId,
    productId,
    orderedAt: { $ne: null },
  })
    .sort({ orderedAt: 1 })
    .select(
      'productTitle sku stockUnit orderUnit orderQty orderedQty acceptedQty returnedQty purchaseOrderId poNumber orderedAt ratePerStockUnitPaise ratePerOrderUnitPaise'
    )
    .lean();

  if (lines.length === 0) {
    return {
      product: { id: String(productId), title: '', sku: '', stockUnit: 'Pcs' },
      series: [],
      summary: null,
    };
  }

  const first = lines[0];
  const series = lines.map((line) => {
    const accepted = Number(line.acceptedQty) || 0;
    const returned = Number(line.returnedQty) || 0;
    return {
      id: String(line._id),
      at: line.orderedAt ? new Date(line.orderedAt).toISOString() : null,
      poNumber: line.poNumber || '',
      purchaseOrderId: String(line.purchaseOrderId),
      orderQty: line.orderQty || 0,
      orderUnit: line.orderUnit || 'Pcs',
      orderedQty: line.orderedQty || 0,
      netReceivedQty: Math.max(0, accepted - returned),
      ratePaise: money(includeRates, line.ratePerStockUnitPaise),
      ratePerOrderUnitPaise: money(includeRates, line.ratePerOrderUnitPaise),
      stockUnit: line.stockUnit || 'Pcs',
    };
  });

  const rated = series.map((point) => point.ratePaise).filter((value) => value != null);
  const newest = series[series.length - 1];
  const previous = series.length > 1 ? series[series.length - 2] : null;
  const current = newest?.ratePaise ?? null;
  const prev = previous?.ratePaise ?? null;

  return {
    product: {
      id: String(productId),
      title: first.productTitle || '',
      sku: first.sku || '',
      stockUnit: first.stockUnit || 'Pcs',
    },
    series,
    summary: {
      currentPaise: current,
      previousPaise: prev,
      deltaPaise: current != null && prev != null ? current - prev : null,
      lowPaise: rated.length ? Math.min(...rated) : null,
      highPaise: rated.length ? Math.max(...rated) : null,
      observations: series.length,
      latestPoNumber: newest?.poNumber || '',
      latestOrderedAt: newest?.at || null,
    },
  };
}
