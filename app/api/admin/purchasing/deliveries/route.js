import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { listDeliveries } from '@/lib/server/purchasing/deliveryService';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { deliveryListSchema, formatZodError } from '@/lib/server/purchasing/schemas';

/**
 * GET /api/admin/purchasing/deliveries
 *
 * Open deliveries for the Deliveries page: headline numbers, a heatmap of
 * items due per day, and one row per order. A placed order stays here until
 * nothing is still expected, including when it has no date. Supports search,
 * supplier, tab and day filters, all applied in the database, and pages the rows.
 *
 * Order rates are never included.
 *
 * Permissions: purchasing:orders:read
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const params = request.nextUrl.searchParams;
  const parsed = deliveryListSchema.safeParse({
    from: params.get('from') || undefined,
    section: params.get('section') || undefined,
    day: params.get('day') || undefined,
    q: params.get('q') || undefined,
    partyId: params.get('partyId') || undefined,
    page: params.get('page') || undefined,
    limit: params.get('limit') || undefined,
  });
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const { total, rows, ...view } = await listDeliveries(parsed.data);
    return apiOk(
      { ...view, rows },
      { meta: pageMeta({ page: parsed.data.page, limit: parsed.data.limit, total }) }
    );
  } catch (error) {
    return errorResponse(error, 'Failed to load deliveries');
  }
}
