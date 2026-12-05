import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { getItemPurchasePanel } from '@/lib/server/purchasing/purchaseHistoryService';
import { objectId } from '@/lib/server/purchasing/schemas';
import { canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * GET /api/admin/purchasing/items/[productId]/history
 *
 * Approved purchases of this item: latest, lowest, and average rate per party,
 * the recent orders, and parties marked as dealing in it. Rates are omitted
 * without purchasing:rates:read.
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const productId = objectId.safeParse(params.productId);
  if (!productId.success) return apiError('Invalid product id', { status: 400 });

  try {
    await connectToDatabase();
    const panel = await getItemPurchasePanel(productId.data, {
      includeRates: canReadPurchaseRates(auth.session.role),
    });
    return apiOk(panel);
  } catch (error) {
    return errorResponse(error, 'Failed to load item history');
  }
}
