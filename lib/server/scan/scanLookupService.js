import 'server-only';

import Product from '@/lib/models/Product';
import { normalizeBarcode } from '@/lib/server/products/barcodeValidation';
import { getProductStockDetail } from '@/lib/server/inventory/inventoryService';
import { compactScanCode, normalizeScanInput, parseScanCode } from '@/lib/shared/scanCode';
import { productPageUrl } from '@/lib/shared/productLabel';
import { childRowListedInStorefrontCatalog } from '@/lib/utils/storefrontCatalogFilter';

export { parseScanCode };

const WEBSITE_BASE = 'https://www.regalhoreca.com';

const PRODUCT_SELECT =
  'title sku barcode slug brand heroImage gallery stockUnit productType parentProductId status deletedAt mrp moneyInPaise visibleOnClient showInCatalog productStatus variants.sku variants.barcode variants.variantId';

function resolveHeroImage(product) {
  if (product?.heroImage?.trim()) return product.heroImage.trim();
  const galleryImage = Array.isArray(product?.gallery) ? product.gallery.find(Boolean) : '';
  return galleryImage || '';
}

function mrpRupees(product) {
  const raw = Number(product?.mrp || 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return product?.moneyInPaise ? Math.round(raw) / 100 : raw;
}

function isOnWebsite(product) {
  const slug = String(product?.slug || '').trim();
  if (!slug) return false;
  if (product?.productStatus === 'inactive') return false;
  if (product?.productType === 'parent') return false;
  if (product?.productType === 'child') {
    return childRowListedInStorefrontCatalog(product);
  }
  return product?.visibleOnClient !== false;
}

function presentProduct(product, match) {
  const slug = product.slug || '';
  const onWebsite = isOnWebsite(product);
  return {
    id: String(product._id),
    title: product.title || '',
    sku: product.sku || '',
    barcode: product.barcode || '',
    slug,
    brand: product.brand || '',
    stockUnit: product.stockUnit || 'Pcs',
    productType: product.productType || '',
    heroImage: resolveHeroImage(product),
    mrp: mrpRupees(product),
    visibleOnClient: product.visibleOnClient !== false,
    showInCatalog: product.showInCatalog === true,
    productStatus: product.productStatus || 'active',
    onWebsite,
    websiteUrl: onWebsite && slug ? productPageUrl(slug, WEBSITE_BASE) : '',
    match,
  };
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scoreRow(row, code, compact) {
  const sku = normalizeScanInput(row.sku || '');
  const barcode = normalizeBarcode(row.barcode);
  const skuCompact = compactScanCode(sku);
  const barcodeCompact = compactScanCode(barcode);
  const codeLower = code.toLowerCase();

  let score = 0;
  let via = 'sku';

  if (barcode && barcode === code) {
    score = 1000;
    via = 'barcode';
  } else if (barcodeCompact && barcodeCompact === compact) {
    score = 950;
    via = 'barcode';
  } else if (sku && sku.toLowerCase() === codeLower) {
    score = 900;
    via = 'sku';
  } else if (skuCompact && skuCompact === compact) {
    score = 850;
    via = 'sku';
  } else if (compact.length >= 3 && skuCompact.endsWith(compact)) {
    score = 700;
    via = 'sku_suffix';
  } else if (compact.length >= 3 && barcodeCompact.endsWith(compact)) {
    score = 680;
    via = 'barcode_suffix';
  }

  // Prefer buyable rows over parent carriers.
  if (row.productType === 'parent') score -= 120;
  else if (row.productType === 'child' || row.parentProductId) score += 40;
  else score += 20;

  const variantHit = Array.isArray(row.variants)
    ? row.variants.find((v) => {
        const vSku = compactScanCode(v?.sku || '');
        const vBarcode = compactScanCode(v?.barcode || '');
        return (
          vSku === compact ||
          vBarcode === compact ||
          (compact.length >= 3 && (vSku.endsWith(compact) || vBarcode.endsWith(compact)))
        );
      })
    : null;

  if (variantHit && score < 800) {
    const vBarcode = compactScanCode(variantHit.barcode || '');
    via = vBarcode === compact || vBarcode.endsWith(compact) ? 'variant_barcode' : 'variant_sku';
    score = Math.max(score, vBarcode === compact ? 820 : 760);
  }

  return { score, via };
}

async function findRankedMatches(code) {
  const normalized = normalizeScanInput(code);
  const compact = compactScanCode(normalized);
  if (!normalized || !compact) return [];

  const escaped = escapeRegex(normalized);
  const escapedCompact = escapeRegex(compact);
  const skuExact = new RegExp(`^${escaped}$`, 'i');
  // Allow optional spaces/dashes between characters for compact equality in Mongo.
  const spacedCompact = compact.split('').map(escapeRegex).join('[\\s\\-_/]*');
  const skuCompactRe = new RegExp(`^${spacedCompact}$`, 'i');
  const suffixRe =
    compact.length >= 3 && /^\d+$/.test(compact)
      ? new RegExp(`${escapeRegex(compact)}$`, 'i')
      : null;

  const or = [
    { barcode: normalized },
    { sku: skuExact },
    { barcode: skuCompactRe },
    { sku: skuCompactRe },
    { 'variants.barcode': normalized },
    { 'variants.sku': skuExact },
    { 'variants.barcode': skuCompactRe },
    { 'variants.sku': skuCompactRe },
  ];

  if (suffixRe) {
    or.push({ sku: suffixRe }, { barcode: suffixRe });
  }

  const rows = await Product.find({
    deletedAt: null,
    $or: or,
  })
    .select(PRODUCT_SELECT)
    .limit(40)
    .lean();

  const ranked = rows
    .map((row) => {
      const { score, via } = scoreRow(row, normalized, compact);
      return { row, score, via };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || String(a.row.title || '').localeCompare(String(b.row.title || '')));

  // Deduplicate by product id, keep best score.
  const seen = new Set();
  const unique = [];
  for (const item of ranked) {
    const id = String(item.row._id);
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(item);
  }

  return unique.slice(0, 10).map((item) =>
    presentProduct(item.row, { via: item.via, code: normalized, score: item.score })
  );
}

async function findBySlugOrId({ slug, productId }) {
  if (productId) {
    const row = await Product.findOne({ _id: productId, deletedAt: null }).select(PRODUCT_SELECT).lean();
    return row ? [presentProduct(row, { via: 'id', code: productId, score: 1000 })] : [];
  }
  if (!slug) return [];
  const row = await Product.findOne({ slug, deletedAt: null }).select(PRODUCT_SELECT).lean();
  return row ? [presentProduct(row, { via: 'slug', code: slug, score: 1000 })] : [];
}

/**
 * Ranked scan lookup for web + mobile scanner.
 * Exact → compact (ignore spaces) → numeric suffix, with parent demotion.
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
      matches = await findRankedMatches(parsed.slug);
    }
  } else {
    matches = await findRankedMatches(parsed.code);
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

  const top = matches[0];
  const second = matches[1];
  const topScore = Number(top.match?.score || 0);
  const secondScore = Number(second?.match?.score || 0);
  // Treat as unambiguous when the leader clearly wins (or only one hit).
  const ambiguous = Boolean(second) && topScore - secondScore < 80 && topScore < 900;

  const primary = ambiguous ? null : top;
  let stock = null;

  if (includeStock && primary) {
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
    matches: ambiguous ? matches : [top],
    product: primary,
    stock,
    ambiguous,
  };
}
