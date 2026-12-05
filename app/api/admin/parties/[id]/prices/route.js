import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import {
  getPartyProductPriceHistory,
  listPartyPriceItems,
} from '@/lib/server/purchasing/purchaseHistoryService';
import { formatZodError, objectId } from '@/lib/server/purchasing/schemas';
import { canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * GET /api/admin/parties/[id]/prices
 *
 * Per-item price board (not a flat dump of every line):
 * - No productId → tracked items for the sidebar (placed lines grouped by item)
 * - ?productId=… → chronological rate series + summary for the graph
 *
 * Rates still come only from placed order lines.
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid party id', { status: 400 });

  const productParam = new URL(request.url).searchParams.get('productId') || '';
  let productId = null;
  if (productParam) {
    const parsedProduct = objectId.safeParse(productParam);
    if (!parsedProduct.success) return apiError(formatZodError(parsedProduct.error));
    productId = parsedProduct.data;
  }

  const includeRates = canReadPurchaseRates(auth.session.role);

  try {
    await connectToDatabase();

    if (productId) {
      const detail = await getPartyProductPriceHistory(id.data, productId, { includeRates });
      return apiOk(detail);
    }

    const items = await listPartyPriceItems(id.data, { includeRates });
    return apiOk(items);
  } catch (error) {
    return errorResponse(error, 'Failed to load price history');
  }
}
