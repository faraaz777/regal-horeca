/**
 * Sales Floor Service
 *
 * Read-only showroom lookup for one role: sales_floor.
 *
 * Responsible for:
 * - Fast SKU search (name, brand, SKU, barcode)
 * - Exact barcode resolution for the in-page camera
 * - Live sellable stock, MRP, selling price, and max discount
 * - Linked alternatives already stored by Product Mapping
 *
 * Does NOT create links, edit products, or read cost / margin / purchase rates.
 *
 * The SKU set matches Product Mapping: non-deleted child and standalone
 * products, including rows hidden from the website and rows with no stock.
 * Parent families are not sellable, so they are excluded.
 */

import 'server-only';

import mongoose from 'mongoose';
import Product from '@/lib/models/Product';
import ProductLink from '@/lib/models/ProductLink';
import Stock from '@/lib/models/Stock';
import { getProductSalesPricing } from '@/lib/server/sales/pricing';

const HIT_SELECT =
  'title sku barcode brand productType parentProductId variationAttributes heroImage gallery sellingPrice price mrp moneyInPaise';

const DETAIL_SELECT =
  'title sku barcode brand productType parentProductId variationAttributes heroImage gallery sellingPrice price mrp moneyInPaise discountPercent maxDiscountPercent';

const SELLABLE_TYPES = ['child', 'standalone'];

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isValidId(id) {
  return mongoose.Types.ObjectId.isValid(String(id || ''));
}

function compactCode(value) {
  return String(value || '').replace(/\s+/g, '').trim();
}

function variantBits(product) {
  const attrs = product?.variationAttributes || {};
  return {
    size: String(attrs.size || '').trim(),
    color: String(attrs.color || '').trim(),
  };
}

function ownImage(product) {
  if (product?.heroImage) return String(product.heroImage);
  const gallery = Array.isArray(product?.gallery) ? product.gallery.find(Boolean) : '';
  return gallery ? String(gallery) : '';
}

function rupeesFromPaise(paise) {
  return Math.round(Number(paise) || 0) / 100;
}

function otherId(link, productId) {
  const self = String(productId);
  return String(link.productA) === self ? String(link.productB) : String(link.productA);
}

async function sellableQtyByProduct(ids) {
  if (!ids.length) return new Map();
  const rows = await Stock.aggregate([
    {
      $match: {
        productId: { $in: ids },
        statusBucket: 'sellable',
        qty: { $gt: 0 },
      },
    },
    { $group: { _id: '$productId', qty: { $sum: '$qty' } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), Number(row.qty) || 0]));
}

/**
 * One extra read for children that only have a photo on the parent.
 * Search hits skip this so typing stays one product query plus stock.
 */
async function parentImageById(docs) {
  const parentIds = docs
    .filter((doc) => !ownImage(doc) && doc.parentProductId)
    .map((doc) => doc.parentProductId);
  if (!parentIds.length) return new Map();
  const parents = await Product.find({ _id: { $in: parentIds }, deletedAt: null })
    .select('heroImage gallery')
    .lean();
  return new Map(parents.map((parent) => [String(parent._id), ownImage(parent)]));
}

function presentHit(doc, qty) {
  const bits = variantBits(doc);
  const pricing = getProductSalesPricing(doc);
  const stockQty = qty.get(String(doc._id)) || 0;
  return {
    id: String(doc._id),
    title: doc.title || '',
    sku: doc.sku || '',
    barcode: doc.barcode || '',
    brand: doc.brand || '',
    size: bits.size,
    color: bits.color,
    imageUrl: ownImage(doc),
    stockQty,
    stockLabel: stockQty > 0 ? 'In Stock' : 'Out of Stock',
    sellingPrice: rupeesFromPaise(pricing.listPricePaise),
  };
}

function presentDetail(doc, qty, images) {
  const bits = variantBits(doc);
  const pricing = getProductSalesPricing(doc);
  const stockQty = qty.get(String(doc._id)) || 0;
  const parentImage = images.get(String(doc.parentProductId || '')) || '';
  return {
    id: String(doc._id),
    title: doc.title || '',
    sku: doc.sku || '',
    barcode: doc.barcode || '',
    brand: doc.brand || '',
    size: bits.size,
    color: bits.color,
    imageUrl: ownImage(doc) || parentImage,
    stockQty,
    stockLabel: stockQty > 0 ? 'In Stock' : 'Out of Stock',
    mrp: rupeesFromPaise(pricing.mrpPaise),
    sellingPrice: rupeesFromPaise(pricing.listPricePaise),
    /**
     * Cap stored on the product (discountPercent, else maxDiscountPercent).
     * lowestPrice is the MRP floor, never below zero and never above selling.
     */
    maxDiscountPercent: pricing.maxDiscountPercent,
    lowestPrice: rupeesFromPaise(pricing.minOfferPricePaise),
  };
}

const sellableFilter = {
  deletedAt: null,
  productType: { $in: SELLABLE_TYPES },
};

async function loadSellable(id, select) {
  if (!isValidId(id)) return null;
  return Product.findOne({ _id: id, ...sellableFilter }).select(select).lean();
}

/**
 * Exact code match uses the sku and barcode indexes.
 * A scanned code must not fall through to a fuzzy title search.
 */
async function findByExactCode(code, select) {
  const compact = compactCode(code);
  if (!compact) return [];
  const exact = await Product.find({
    ...sellableFilter,
    $or: [{ barcode: compact }, { sku: compact }],
  })
    .select(select)
    .limit(5)
    .lean();
  if (exact.length || !/[A-Za-z]/.test(compact)) return exact;

  /**
   * SKU labels are sometimes scanned in a different case than the master.
   * Numeric barcodes stay on the index match above.
   */
  return Product.find({
    ...sellableFilter,
    sku: new RegExp(`^${escapeRegExp(compact)}$`, 'i'),
  })
    .select(select)
    .limit(5)
    .lean();
}

/**
 * @param {string} q
 * @param {number} [limit]
 */
export async function searchFloorProducts(q, limit = 12) {
  const term = compactCode(q).length >= 2 && !/\s/.test(String(q || '').trim())
    ? compactCode(q)
    : String(q || '').trim();
  if (term.length < 2) return [];

  const capped = Math.min(Math.max(Number(limit) || 12, 1), 20);
  const codeLike = /^[A-Za-z0-9-]+$/.test(term);

  let docs = [];
  if (codeLike) {
    docs = await findByExactCode(term, HIT_SELECT);
  }

  if (!docs.length) {
    const pattern = new RegExp(escapeRegExp(term), 'i');
    docs = await Product.find({
      ...sellableFilter,
      $or: [{ title: pattern }, { sku: pattern }, { barcode: pattern }, { brand: pattern }],
    })
      .select(HIT_SELECT)
      .sort({ title: 1 })
      .limit(capped)
      .lean();
  }

  const qty = await sellableQtyByProduct(docs.map((doc) => doc._id));
  return docs.map((doc) => presentHit(doc, qty));
}

async function presentLinked(source, peers, linkRows) {
  const images = await parentImageById([source, ...peers]);
  const qty = await sellableQtyByProduct([source, ...peers].map((doc) => doc._id));
  const peerById = new Map(peers.map((doc) => [String(doc._id), doc]));
  const product = presentDetail(source, qty, images);

  const links = [];
  for (const link of linkRows) {
    const peer = peerById.get(otherId(link, source._id));
    if (!peer) continue;
    links.push({
      id: String(link._id),
      note: link.note || '',
      product: presentDetail(peer, qty, images),
    });
  }

  links.sort((a, b) => {
    const stockRank = Number(b.product.stockQty > 0) - Number(a.product.stockQty > 0);
    if (stockRank) return stockRank;
    return a.product.sellingPrice - b.product.sellingPrice;
  });

  return { product, links };
}

/**
 * @param {string} productId
 */
export async function getFloorProduct(productId) {
  const source = await loadSellable(productId, DETAIL_SELECT);
  if (!source) return null;

  const links = await ProductLink.find({
    $or: [{ productA: source._id }, { productB: source._id }],
  })
    .select('productA productB note')
    .lean();

  const peerIds = links.map((link) => otherId(link, source._id)).filter(isValidId);
  const peers = peerIds.length
    ? await Product.find({ _id: { $in: peerIds }, ...sellableFilter })
        .select(DETAIL_SELECT)
        .lean()
    : [];

  return presentLinked(source, peers, links);
}

/**
 * Camera and hardware scanners call this. Exact barcode, then exact SKU.
 * Never a partial match.
 *
 * @param {string} code
 */
export async function getFloorProductByBarcode(code) {
  const docs = await findByExactCode(code, DETAIL_SELECT);
  if (!docs.length) return null;

  const qty = await sellableQtyByProduct(docs.map((doc) => doc._id));
  docs.sort((a, b) => (qty.get(String(b._id)) || 0) - (qty.get(String(a._id)) || 0));
  return getFloorProduct(docs[0]._id);
}
