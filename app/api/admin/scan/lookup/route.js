import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { lookupScanCode } from '@/lib/server/scan/scanLookupService';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/scan/lookup?code=...
 *
 * Exact product lookup for the browser scanner prototype.
 * Accepts barcode, SKU, product ObjectId, or a product-page QR URL.
 */
export async function GET(request) {
  const auth = await requireAuth(request, {
    permissions: ['inventory:read', 'products:read'],
  });
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code') || '';
  const stockParam = String(searchParams.get('includeStock') || '1').toLowerCase();
  const includeStock = stockParam !== '0' && stockParam !== 'false' && stockParam !== 'no';

  try {
    await connectToDatabase();
    const result = await lookupScanCode(code, { includeStock });
    if (!result.found) {
      return NextResponse.json(
        {
          success: false,
          found: false,
          error: 'No product matched this code',
          parsed: result.parsed,
          matches: [],
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      found: true,
      ambiguous: result.ambiguous,
      parsed: result.parsed,
      product: result.product,
      matches: result.matches,
      stock: result.stock,
    });
  } catch (error) {
    const status = error.status || 500;
    return NextResponse.json(
      { success: false, error: error.message || 'Scan lookup failed' },
      { status }
    );
  }
}
