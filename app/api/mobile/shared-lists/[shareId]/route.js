import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { updateSharedList } from '@/lib/server/sharedLists/sharedListService';

export const dynamic = 'force-dynamic';

/**
 * PUT /api/mobile/shared-lists/[shareId]
 * Auth required. Refresh an existing public snapshot (same owner).
 */
export async function PUT(request, { params }) {
  const auth = await requireAuth(request, {
    permissions: ['inventory:read', 'products:read'],
  });
  if (auth.error) return auth.error;

  try {
    const { shareId } = await params;
    const body = await request.json();
    await connectToDatabase();
    const origin = new URL(request.url).origin;
    const presented = await updateSharedList(shareId, {
      title: body?.title,
      description: body?.description,
      coverUrl: body?.coverUrl,
      items: body?.items,
      userId: auth.session.userId,
      origin,
    });
    return NextResponse.json({ success: true, ...presented });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not update shared list';
    const status =
      message === 'Shared list not found' ? 404 : message === 'Forbidden' ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
