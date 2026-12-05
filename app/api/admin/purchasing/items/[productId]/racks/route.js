import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { listSellableRacks } from '@/lib/server/purchasing/receivingService';
import { objectId } from '@/lib/server/purchasing/schemas';

/**
 * GET /api/admin/purchasing/items/[productId]/racks
 *
 * Sellable racks for the return form. Reads the stock snapshot, not the ledger.
 *
 * Permissions: purchasing:receipts:write
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:receipts:write' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.productId);
  if (!id.success) return apiError('Invalid product id', { status: 400 });

  try {
    await connectToDatabase();
    const result = await listSellableRacks(id.data);
    return apiOk(result.racks, { meta: { truncated: result.truncated } });
  } catch (error) {
    return errorResponse(error, 'Failed to load racks');
  }
}
