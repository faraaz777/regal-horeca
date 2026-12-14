import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/connect';
import { getSharedListByShareId } from '@/lib/server/sharedLists/sharedListService';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/shared-lists/[shareId]
 * Public — no auth. Catalog fields only.
 */
export async function GET(request, { params }) {
  try {
    const { shareId } = await params;
    await connectToDatabase();
    const origin = new URL(request.url).origin;
    const presented = await getSharedListByShareId(shareId, origin);
    if (!presented) {
      return NextResponse.json({ error: 'List not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, ...presented });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not load list';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
