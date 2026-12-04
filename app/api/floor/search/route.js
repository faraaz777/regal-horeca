/**
 * GET /api/floor/search?q=
 *
 * Sellable SKU lookup for the Sales Floor phone.
 * Returns a short hit list. Stock and selling price are live reads.
 *
 * Permissions: sales-floor:read
 */

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { connectToDatabase } from '@/lib/db/connect';
import { searchFloorProducts } from '@/lib/server/salesFloor/floorService';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'sales-floor:read' });
  if (auth.error) return auth.error;

  try {
    await connectToDatabase();
    const q = new URL(request.url).searchParams.get('q') || '';
    const data = await searchFloorProducts(q, 12);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Sales floor search error:', error);
    return NextResponse.json({ success: false, error: 'Search failed.' }, { status: 500 });
  }
}
