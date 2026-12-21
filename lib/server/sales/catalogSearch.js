import 'server-only';

import Product from '@/lib/models/Product';
import Category from '@/lib/models/Category';

void Category;

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function salesCatalogBaseFilter() {
  return {
    deletedAt: null,
    productStatus: { $ne: 'inactive' },
    productType: { $ne: 'parent' },
  };
}

const PRODUCT_TEXT_FIELDS = (regex) => [
  { title: regex },
  { sku: regex },
  { barcode: regex },
  { brand: regex },
  { tags: regex },
  { searchBlob: regex },
  { hsnCode: regex },
  { summary: regex },
  { description: regex },
  { businessTypeSlugs: regex },
  { 'colorVariants.colorName': regex },
  { 'filters.values': regex },
  { 'variationAttributes.color': regex },
  { 'variationAttributes.size': regex },
];

function looksLikeCatalogCode(token) {
  const value = String(token || '').trim();
  if (value.length < 3 || value.length > 48) return false;
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value)) return false;
  return /\d/.test(value);
}

function catalogCodeValues(token) {
  const value = String(token || '').trim();
  return [...new Set([value, value.toUpperCase(), value.toLowerCase()])];
}

async function exactSkuOrBarcodeHits(token) {
  const values = catalogCodeValues(token);
  return Product.find({
    deletedAt: null,
    $or: [{ sku: { $in: values } }, { barcode: { $in: values } }],
  })
    .select('_id productType parentProductId')
    .limit(40)
    .lean();
}

function exactCodeFilter(hits) {
  const hitIds = hits.map((row) => row._id);
  const parentHitIds = hits.filter((row) => row.productType === 'parent').map((row) => row._id);
  const childParentIds = hits.map((row) => row.parentProductId).filter(Boolean);
  const branches = [{ _id: { $in: hitIds } }];
  // Parent SKU/barcode should still surface that family's variant rows.
  if (parentHitIds.length > 0) {
    branches.push({ parentProductId: { $in: parentHitIds } });
  }
  // Child SKU/barcode should also return the parent so admin grouping still works.
  if (childParentIds.length > 0) {
    branches.push({ _id: { $in: childParentIds } });
  }
  return branches.length === 1 ? branches[0] : { $or: branches };
}

async function categoryIdsForToken(token) {
  const regex = new RegExp(escapeRegex(token), 'i');
  const rows = await Category.find({ name: regex }).select('_id').limit(40).lean();
  return rows.map((r) => r._id);
}

async function parentIdsForToken(token) {
  const regex = new RegExp(escapeRegex(token), 'i');
  const rows = await Product.find({
    deletedAt: null,
    productType: 'parent',
    $or: PRODUCT_TEXT_FIELDS(regex),
  })
    .select('_id')
    .lean();
  return rows.map((r) => r._id);
}

function tokenMatchBranch(regex, categoryIds, parentIds) {
  const branches = [{ $or: PRODUCT_TEXT_FIELDS(regex) }];

  if (categoryIds.length > 0) {
    branches.push({
      $or: [
        { categoryId: { $in: categoryIds } },
        { categoryIds: { $in: categoryIds } },
      ],
    });
  }

  if (parentIds.length > 0) {
    branches.push({ parentProductId: { $in: parentIds } });
  }

  return branches.length === 1 ? branches[0] : { $or: branches };
}

export async function buildSalesCatalogSearchFilter(term) {
  const tokens = String(term || '')
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) return null;

  const lookups = await Promise.all(
    tokens.map(async (token) => {
      if (looksLikeCatalogCode(token)) {
        const hits = await exactSkuOrBarcodeHits(token);
        if (hits.length > 0) return exactCodeFilter(hits);
      }
      const [categoryIds, parentIds] = await Promise.all([
        categoryIdsForToken(token),
        parentIdsForToken(token),
      ]);
      const regex = new RegExp(escapeRegex(token), 'i');
      return tokenMatchBranch(regex, categoryIds, parentIds);
    })
  );

  if (lookups.length === 1) return lookups[0];
  return { $and: lookups };
}
