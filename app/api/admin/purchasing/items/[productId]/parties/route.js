import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { listPartiesForProduct } from '@/lib/server/purchasing/partyService';
import { objectId } from '@/lib/server/purchasing/schemas';

/**
 * GET /api/admin/purchasing/items/[productId]/parties
 *
 * Parties that deal in this item, preferred first. Feeds the item panel in
 * the order editor and the reorder list. No rates in this response.
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, {
    permissions: ['purchasing:orders:read', 'purchasing:demands:create'],
  });
  if (auth.error) return auth.error;

  const productId = objectId.safeParse(params.productId);
  if (!productId.success) return apiError('Invalid product id', { status: 400 });

  try {
    await connectToDatabase();
    const parties = await listPartiesForProduct(productId.data);
    return apiOk(parties);
  } catch (error) {
    return errorResponse(error, 'Failed to load parties for item');
  }
}
