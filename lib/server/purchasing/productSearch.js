import 'server-only';

import Product from '@/lib/models/Product';

/**
 * Product lookup for buying.
 *
 * Differs from the stock-movement search on purpose: it does not require the
 * item to have ledger rows. A new item must be orderable before anything is
 * in stock. Parents are excluded because stock lives on their variants.
 *
 * Tiers run in order and stop at the first that finds something. Exact and
 * prefix code matches use the sku and barcode indexes; the title tier is the
 * only unindexed scan and is capped by the limit.
 */

const FIELDS = 'title sku barcode stockUnit brand heroImage productType gstPercent departmentId';

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toHit(row) {
  return {
    id: String(row._id),
    title: row.title || '',
    sku: row.sku || '',
    barcode: row.barcode || '',
    stockUnit: row.stockUnit || 'Pcs',
    gstPercent: Number(row.gstPercent) || 0,
    brand: row.brand || '',
    departmentId: row.departmentId ? String(row.departmentId) : null,
    heroImage: row.heroImage || '',
    productType: row.productType || 'standalone',
  };
}

export async function searchPurchasableProducts(raw, limit = 15) {
  const term = String(raw || '').replace(/[\r\n]+/g, ' ').trim();
  if (!term) return [];

  const live = { deletedAt: null, productType: { $ne: 'parent' } };
  const compact = term.replace(/\s+/g, '');
  const codes = [...new Set([term, compact].filter(Boolean))];

  const exact = await Product.find({
    ...live,
    $or: codes.flatMap((code) => [{ sku: code }, { barcode: code }]),
  })
    .select(FIELDS)
    .limit(limit)
    .lean();
  if (exact.length) return exact.map(toHit);

  const prefix = await Product.find({
    ...live,
    $or: codes.flatMap((code) => {
      const pattern = new RegExp(`^${escapeRegex(code)}`, 'i');
      return [{ sku: pattern }, { barcode: pattern }];
    }),
  })
    .select(FIELDS)
    .limit(limit)
    .lean();
  if (prefix.length) return prefix.map(toHit);

  const words = term.split(/\s+/).filter((word) => word.length >= 2);
  if (!words.length) return [];

  const titled = await Product.find({
    ...live,
    $and: words.map((word) => ({ title: new RegExp(escapeRegex(word), 'i') })),
  })
    .select(FIELDS)
    .limit(limit)
    .lean();
  return titled.map(toHit);
}
