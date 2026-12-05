import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { listReorder } from '@/lib/server/purchasing/reorderService';
import { formatZodError, reorderListSchema } from '@/lib/server/purchasing/schemas';
import { canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * GET /api/admin/purchasing/reorder
 *
 * Maintained items where on hand plus open orders is under the minimum.
 * The saved reorder quantity and the quantity to reach maximum are both
 * returned. Rates are omitted without purchasing:rates:read.
 *
 * Permissions: purchasing:orders:read
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const parsed = reorderListSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const includeRates = canReadPurchaseRates(auth.session.role);
    const { items, total, page, limit, belowMinimum } = await listReorder(parsed.data, { includeRates });
    return apiOk(items, { meta: { ...pageMeta({ page, limit, total }), belowMinimum } });
  } catch (error) {
    return errorResponse(error, 'Failed to load the reorder list');
  }
}
