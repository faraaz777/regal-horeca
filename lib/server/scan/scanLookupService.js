import 'server-only';

import Product from '@/lib/models/Product';
import { normalizeBarcode } from '@/lib/server/products/barcodeValidation';
import { getProductStockDetail } from '@/lib/server/inventory/inventoryService';
import { parseScanCode } from '@/lib/shared/scanCode';

export { parseScanCode };

const PRODUCT_SELECT =
  'title sku barcode slug brand heroImage gallery stockUnit productType parentProductId status deletedAt variants.sku variants.barcode variants.variantId';

function resolveHeroImage(product) {
  if (product?.heroImage?.trim()) return product.heroImage.trim();
  const galleryImage = Array.isArray(product?.gallery) ? product.gallery.find(Boolean) : '';
  return galleryImage || '';
}

function presentProduct(product, match) {
  return {
    id: String(product._id),
    title: product.title || '',
    sku: product.sku || '',
    barcode: product.barcode || '',
    slug: product.slug || '',
    brand: product.brand || '',
    stockUnit: product.stockUnit || 'Pcs',
    productType: product.productType || '',
    heroImage: resolveHeroImage(product),
    match,
  };
}

async function findByExactFields(code) {
  const normalized = normalizeBarcode(code);
  if (!normalized) return [];

  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const skuExact = new RegExp(`^${escaped}$`, 'i');

  const rows = await Product.find({
    deletedAt: null,
    $or: [
      { barcode: normalized },
      { sku: skuExact },
      { 'variants.barcode': normalized },
      { 'variants.sku': skuExact },
    ],
  })
    .select(PRODUCT_SELECT)
    .limit(10)
    .lean();

  return rows.map((row) => {
    const barcodeHit = normalizeBarcode(row.barcode) === normalized;
    const skuHit = String(row.sku || '').toLowerCase() === normalized.toLowerCase();
    const variantHit = Array.isArray(row.variants)
      ? row.variants.find(
          (v) =>
            normalizeBarcode(v?.barcode) === normalized ||
            String(v?.sku || '').toLowerCase() === normalized.toLowerCase()
        )
      : null;

    let via = 'sku';
    if (barcodeHit) via = 'barcode';
    else if (variantHit && normalizeBarcode(variantHit.barcode) === normalized) via = 'variant_barcode';
    else if (variantHit) via = 'variant_sku';

    return presentProduct(row, { via, code: normalized });
  });
}

async function findBySlugOrId({ slug, productId }) {
  if (productId) {
    const row = await Product.findOne({ _id: productId, deletedAt: null }).select(PRODUCT_SELECT).lean();
    return row ? [presentProduct(row, { via: 'id', code: productId })] : [];
  }
  if (!slug) return [];
  const row = await Product.findOne({ slug, deletedAt: null }).select(PRODUCT_SELECT).lean();
  return row ? [presentProduct(row, { via: 'slug', code: slug })] : [];
}

/**
 * Exact scan lookup for the web/mobile scanner prototype.
 * Prefers barcode → SKU → slug/URL → id. Ambiguous matches stay listed.
 */
export async function lookupScanCode(rawCode, { includeStock = true } = {}) {
  const parsed = parseScanCode(rawCode);
  if (parsed.kind === 'empty') {
    const err = new Error('Enter or scan a code');
    err.status = 400;
    throw err;
  }

  let matches = [];
  if (parsed.kind === 'product_url' || parsed.kind === 'product_path' || parsed.kind === 'object_id') {
    matches = await findBySlugOrId(parsed);
    if (!matches.length && parsed.kind !== 'object_id') {
      matches = await findByExactFields(parsed.slug);
    }
  } else {
    matches = await findByExactFields(parsed.code);
  }

  if (!matches.length) {
    return {
      found: false,
      parsed,
      matches: [],
      product: null,
      stock: null,
      ambiguous: false,
    };
  }

  const ambiguous = matches.length > 1;
  const primary = matches[0];
  let stock = null;

  if (includeStock && !ambiguous) {
    try {
      const detail = await getProductStockDetail(primary.id);
      stock = {
        sellableQty: detail.sellableQty,
        soldQty: detail.soldQty,
        stockStatus: detail.stockStatus,
        condition: detail.condition,
        locations: (detail.locations || []).map((row) => ({
          locationId: row.locationId ? String(row.locationId) : null,
          locationPath: row.locationPath || row.locationCodePath || '—',
          qty: row.qty ?? row.sellableQty ?? 0,
          statusBucket: row.statusBucket || 'sellable',
        })),
      };
    } catch {
      stock = null;
    }
  }

  return {
    found: true,
    parsed,
    matches,
    product: ambiguous ? null : primary,
    stock,
    ambiguous,
  };
}
