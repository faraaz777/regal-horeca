import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { createSharedList } from '@/lib/server/sharedLists/sharedListService';

export const dynamic = 'force-dynamic';

/**
 * POST /api/mobile/shared-lists
 * Auth required. Publishes a public list snapshot for WhatsApp / deep links.
 */
export async function POST(request) {
  const auth = await requireAuth(request, {
    permissions: ['inventory:read', 'products:read'],
  });
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    await connectToDatabase();
    const origin = new URL(request.url).origin;
    const presented = await createSharedList({
      title: body?.title,
      description: body?.description,
      coverUrl: body?.coverUrl,
      items: body?.items,
      userId: auth.session.userId,
      origin,
    });
    return NextResponse.json({ success: true, ...presented });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not share list';
    const status = message === 'Forbidden' ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
