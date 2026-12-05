import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { toPutAway } from '@/lib/server/purchasing/presenters';
import { listPutAways } from '@/lib/server/purchasing/putAwayService';
import { formatZodError, objectId, receiptListSchema } from '@/lib/server/purchasing/schemas';

/**
 * GET /api/admin/purchasing/orders/[id]/put-aways
 *
 * Read-only: when inventory put this order's received goods on racks.
 *
 * Permissions:
 * purchasing:orders:read
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid order id', { status: 400 });

  const parsed = receiptListSchema.safeParse({
    page: request.nextUrl.searchParams.get('page') || undefined,
    limit: request.nextUrl.searchParams.get('limit') || undefined,
  });
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await listPutAways(id.data, parsed.data);
    if (!result) return apiError('Order not found', { status: 404, code: 'NOT_FOUND' });
    return apiOk(result.rows.map(toPutAway), {
      meta: pageMeta({ page: parsed.data.page, limit: parsed.data.limit, total: result.total }),
    });
  } catch (error) {
    return errorResponse(error, 'Failed to load put-aways');
  }
}
