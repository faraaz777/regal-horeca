import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { searchPurchasableProducts } from '@/lib/server/purchasing/productSearch';
import { formatZodError, productSearchSchema } from '@/lib/server/purchasing/schemas';

/**
 * GET /api/admin/purchasing/products/search?q=...
 *
 * Item picker for orders, party items, and purchase requirements. Does not
 * require stock history, unlike the stock-movement search.
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, {
    permissions: ['purchasing:orders:read', 'purchasing:parties:read', 'purchasing:demands:create'],
  });
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const parsed = productSearchSchema.safeParse(Object.fromEntries(searchParams));
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const items = await searchPurchasableProducts(parsed.data.q, parsed.data.limit);
    return apiOk(items);
  } catch (error) {
    return errorResponse(error, 'Product search failed');
  }
}
