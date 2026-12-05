/**
 * Normalize scanner input: raw barcode/SKU, product ObjectId, or QR PDP URL.
 */
export function parseScanCode(raw) {
  const value = String(raw ?? '').trim();
  if (!value) {
    return { code: '', kind: 'empty', slug: '', productId: '' };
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
      return { code: value, kind: 'product_url', slug, productId: '' };
    }
  }

  const slugOnly = value.match(/^\/?products\/([^/?#]+)/i);
  if (slugOnly?.[1]) {
    const slug = decodeURIComponent(slugOnly[1]).trim();
    return { code: value, kind: 'product_path', slug, productId: '' };
  }

  if (/^[a-f\d]{24}$/i.test(value)) {
    return { code: value, kind: 'object_id', slug: '', productId: value };
  }

  return { code: value, kind: 'code', slug: '', productId: '' };
}
