import 'server-only';

import StockLedger from '@/lib/models/StockLedger';
import Stock from '@/lib/models/Stock';
import InventoryRule from '@/lib/models/InventoryRule';
import Product from '@/lib/models/Product';
import { buildSalesCatalogSearchFilter } from '@/lib/server/sales/catalogSearch';
import {
  parseCsvParam,
  buildBrandMatch,
  buildColorMatch,
} from '@/lib/server/products/productFilterMatch';

/**
 * Inventory list/search base — same sellable rows as the sales floor (non-parent),
 * without sales-only gates (inactive status, stock filters, storefront visibility).
 */
export function inventoryProductBaseFilter() {
  return {
    deletedAt: null,
    productType: { $ne: 'parent' },
  };
}

/**
 * MongoDB match for inventory product search — mirrors sales-floor catalog query
 * composition so brand/name/SKU lookups return the same product set.
 *
 * `brand` (singular) remains for the live inventory list page.
 * `brands` / `colors` (CSV or arrays) match Manage Products / catalog filters —
 * Add-to-inventory discovery must use catalog facets, not ledger-only brands.
 */
export async function buildInventoryProductQuery({
  search = '',
  categoryId = '',
  brand = '',
  brands = '',
  colors = '',
} = {}) {
  const and = [inventoryProductBaseFilter()];

  const term = String(search || '').trim();
  if (term) {
    const searchFilter = await buildSalesCatalogSearchFilter(term);
    if (searchFilter) and.push(searchFilter);
  }

  const cat = String(categoryId || '').trim();
  if (cat) {
    and.push({
      $or: [{ categoryId: cat }, { categoryIds: cat }],
    });
  }

  const brandList = parseCsvParam(brands);
  const brandVal = String(brand || '').trim();
  if (brandList.length > 0) {
    const brandMatch = buildBrandMatch(brandList);
    if (brandMatch) and.push(brandMatch);
  } else if (brandVal) {
    and.push({ brand: brandVal });
  }

  const colorMatch = buildColorMatch(colors);
  if (colorMatch) and.push(colorMatch);

  if (and.length === 1) return and[0];
  return { $and: and };
}

/**
 * Presence signal used by Add-to-inventory badges and the inventoryStatus filter.
 * Must stay aligned with search route enrichment:
 * inInventory = ledger history OR any positive Stock row.
 */
export async function getInventoryPresenceProductIds() {
  const [stockIds, ledgerIds] = await Promise.all([
    Stock.distinct('productId', { qty: { $gt: 0 } }),
    StockLedger.distinct('productId'),
  ]);

  const seen = new Set();
  for (const id of [...stockIds, ...ledgerIds]) {
    if (id) seen.add(String(id));
  }
  return [...seen];
}

/**
 * Tracked-in-inventory join, done inside MongoDB.
 *
 * A product is "in inventory" when it has ledger history, a Stock row,
 * or an InventoryRule. The list used to read all of those product ids
 * into the app and send them back inside every query (about 4,000 ids
 * each way). On a network-throttled cluster that transfer, not the
 * query, was the wait.
 *
 * Here products and the three inventory collections are unioned and
 * grouped by product id, so the match happens on the database and only
 * the requested page of ids comes back. A per-product $lookup was
 * measured at about 3 s for the same result; union + group is ~0.25 s.
 *
 * Output rows: { _id, ...productFields } plus, with withStockFacts:
 *   onHandQty        sum of sellable Stock qty (0 when no rows)
 *   minStock         InventoryRule.minStock, null when no rule
 *   maxStock         InventoryRule.maxStock, null when no rule
 *   deadStockMarked  InventoryRule.deadStockMarked, null when no rule
 *
 * InventoryRule.productId is unique, so $max just picks the one value.
 */
function trackedProductStages(productMatch, { productFields = [], withStockFacts = false } = {}) {
  const tracked = { tracked: { $literal: 1 } };
  const carried = Object.fromEntries(productFields.map((field) => [field, { $max: `$${field}` }]));

  const stockGroup = withStockFacts
    ? {
        _id: '$productId',
        onHandQty: {
          $sum: {
            $cond: [
              { $eq: ['$statusBucket', 'sellable'] },
              { $ifNull: ['$qty', { $ifNull: ['$sellableQty', 0] }] },
              0,
            ],
          },
        },
      }
    : { _id: '$productId' };

  const ruleProject = withStockFacts
    ? { _id: '$productId', minStock: 1, maxStock: 1, deadStockMarked: 1, ...tracked }
    : { _id: '$productId', ...tracked };

  const stockFacts = withStockFacts
    ? {
        onHandQty: { $sum: '$onHandQty' },
        minStock: { $max: '$minStock' },
        maxStock: { $max: '$maxStock' },
        deadStockMarked: { $max: '$deadStockMarked' },
      }
    : {};

  return [
    { $match: productMatch },
    {
      $project: {
        _id: 1,
        isProduct: { $literal: 1 },
        ...Object.fromEntries(productFields.map((field) => [field, 1])),
      },
    },
    {
      $unionWith: {
        coll: Stock.collection.name,
        pipeline: [{ $group: stockGroup }, { $addFields: tracked }],
      },
    },
    {
      $unionWith: {
        coll: InventoryRule.collection.name,
        pipeline: [{ $project: ruleProject }],
      },
    },
    {
      $unionWith: {
        coll: StockLedger.collection.name,
        pipeline: [{ $group: { _id: '$productId' } }, { $addFields: tracked }],
      },
    },
    {
      $group: {
        _id: '$_id',
        isProduct: { $max: '$isProduct' },
        tracked: { $max: '$tracked' },
        ...carried,
        ...stockFacts,
      },
    },
    { $match: { isProduct: 1, tracked: 1 } },
  ];
}

/**
 * aggregate() does not cast like find() does, so a categoryId string
 * would never equal the stored ObjectId. Casting through the Product
 * schema keeps the match identical to the find() the list used before.
 */
async function buildCastInventoryProductMatch(filters) {
  const match = await buildInventoryProductQuery(filters);
  return Product.find().cast(Product, match);
}

/**
 * Live ledger list — only products added via inventory intake or with location stock.
 *
 * Returns one page of product ids (newest first, _id breaks ties so
 * pagination stays stable) and the total match count in one round trip.
 *
 * `stockFactsMatch` is an optional $match body over the stock facts
 * documented on trackedProductStages. It lets stock level, condition and
 * article status filter on the database instead of loading every product.
 */
export async function findInventoryLedgerProductIds({
  search = '',
  categoryId = '',
  brand = '',
  brands = '',
  colors = '',
  stockFactsMatch = null,
  skip = 0,
  limit = 50,
} = {}) {
  const productMatch = await buildCastInventoryProductMatch({
    search,
    categoryId,
    brand,
    brands,
    colors,
  });

  const [result] = await Product.aggregate([
    ...trackedProductStages(productMatch, {
      productFields: ['createdAt'],
      withStockFacts: Boolean(stockFactsMatch),
    }),
    ...(stockFactsMatch ? [{ $match: stockFactsMatch }] : []),
    { $sort: { createdAt: -1, _id: -1 } },
    {
      $facet: {
        page: [{ $skip: skip }, { $limit: limit }, { $project: { _id: 1 } }],
        total: [{ $count: 'count' }],
      },
    },
  ]);

  return {
    ids: (result?.page || []).map((row) => row._id),
    total: result?.total?.[0]?.count || 0,
  };
}

/**
 * Distinct brand values across products in the live inventory ledger.
 */
export async function findInventoryLedgerBrands() {
  const productMatch = Product.find().cast(Product, {
    ...inventoryProductBaseFilter(),
    brand: { $exists: true, $nin: [null, ''] },
  });

  const rows = await Product.aggregate([
    ...trackedProductStages(productMatch, { productFields: ['brand'] }),
    { $group: { _id: '$brand' } },
  ]);

  return rows.map((row) => row._id);
}
