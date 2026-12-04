/**
 * GET /api/floor/products/:id
 *
 * One sellable SKU plus its mapped alternatives.
 * Prices, max discount, and sellable stock are read live.
 *
 * Permissions: sales-floor:read
 */

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { connectToDatabase } from '@/lib/db/connect';
import { getFloorProduct } from '@/lib/server/salesFloor/floorService';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'sales-floor:read' });
  if (auth.error) return auth.error;

  try {
    await connectToDatabase();
    const { id } = params;
    const data = await getFloorProduct(id);
    if (!data) {
      return NextResponse.json({ success: false, error: 'Product not found.' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Sales floor product error:', error);
    return NextResponse.json({ success: false, error: 'Could not load the product.' }, { status: 500 });
  }
}
