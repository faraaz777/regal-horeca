/**
 * Normalize scanner input: raw barcode/SKU, product ObjectId, or QR PDP URL.
 */

/** Trim + collapse internal whitespace. */
export function normalizeScanInput(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Remove spaces/dashes for compact compare: "P 6161" → "p6161". */
export function compactScanCode(raw) {
  return normalizeScanInput(raw).replace(/[\s\-_/]+/g, '').toLowerCase();
}

/**
 * Normalize scanner input: raw barcode/SKU, product ObjectId, or QR PDP URL.
 */
export function parseScanCode(raw) {
  const value = normalizeScanInput(raw);
  if (!value) {
    return { code: '', kind: 'empty', slug: '', productId: '', compact: '' };
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    url = null;
  }

  if (url) {
    const path = url.pathname || '';
    const productMatch = path.match(/\/products\/([^/?#]+)/i);
    if (productMatch?.[1]) {
      const slug = decodeURIComponent(productMatch[1]).trim();
      return {
        code: value,
        kind: 'product_url',
        slug,
        productId: '',
        compact: compactScanCode(slug),
      };
    }
  }

  const slugOnly = value.match(/^\/?products\/([^/?#]+)/i);
  if (slugOnly?.[1]) {
    const slug = decodeURIComponent(slugOnly[1]).trim();
    return {
      code: value,
      kind: 'product_path',
      slug,
      productId: '',
      compact: compactScanCode(slug),
    };
  }

  if (/^[a-f\d]{24}$/i.test(value)) {
    return {
      code: value,
      kind: 'object_id',
      slug: '',
      productId: value,
      compact: value.toLowerCase(),
    };
  }

  return {
    code: value,
    kind: 'code',
    slug: '',
    productId: '',
    compact: compactScanCode(value),
  };
}
