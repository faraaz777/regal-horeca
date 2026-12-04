/**
 * GET /api/floor/barcode?code=
 *
 * Exact barcode (then exact SKU) for the in-page camera.
 * A partial or fuzzy match is intentionally not used here.
 *
 * Permissions: sales-floor:read
 */

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { connectToDatabase } from '@/lib/db/connect';
import { getFloorProductByBarcode } from '@/lib/server/salesFloor/floorService';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'sales-floor:read' });
  if (auth.error) return auth.error;

  try {
    await connectToDatabase();
    const code = new URL(request.url).searchParams.get('code') || '';
    if (!String(code).trim()) {
      return NextResponse.json({ success: false, error: 'Scan a barcode.' }, { status: 400 });
    }

    const data = await getFloorProductByBarcode(code);
    if (!data) {
      return NextResponse.json({ success: false, error: 'No product for that barcode.' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Sales floor barcode error:', error);
    return NextResponse.json({ success: false, error: 'Could not read that barcode.' }, { status: 500 });
  }
}
