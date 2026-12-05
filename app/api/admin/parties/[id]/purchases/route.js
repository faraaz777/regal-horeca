import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { listPartyPurchases } from '@/lib/server/purchasing/purchaseHistoryService';
import { formatZodError, objectId, orderListSchema } from '@/lib/server/purchasing/schemas';
import { canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * GET /api/admin/parties/[id]/purchases
 *
 * Orders that were actually placed with this party. Drafts are excluded,
 * because a draft has not made the party a supplier.
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid party id', { status: 400 });

  const parsed = orderListSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const { items, total, page, limit } = await listPartyPurchases(id.data, {
      page: parsed.data.page,
      limit: parsed.data.limit,
      includeRates: canReadPurchaseRates(auth.session.role),
    });
    return apiOk(items, { meta: pageMeta({ page, limit, total }) });
  } catch (error) {
    return errorResponse(error, 'Failed to load purchases');
  }
}
