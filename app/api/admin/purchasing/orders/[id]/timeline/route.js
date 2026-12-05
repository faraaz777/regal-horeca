import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { listOrderTimeline } from '@/lib/server/purchasing/purchaseOrderService';
import { toTimelineEntry } from '@/lib/server/purchasing/presenters';
import { objectId } from '@/lib/server/purchasing/schemas';

/**
 * GET /api/admin/purchasing/orders/[id]/timeline
 *
 * Who did what, from the shared audit log. Rates are not included.
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid order id', { status: 400 });

  try {
    await connectToDatabase();
    const rows = await listOrderTimeline(id.data);
    if (!rows) return apiError('Order not found', { status: 404, code: 'NOT_FOUND' });
    return apiOk(rows.map(toTimelineEntry));
  } catch (error) {
    return errorResponse(error, 'Failed to load the order history');
  }
}
