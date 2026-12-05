import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { toOrderDetail } from '@/lib/server/purchasing/presenters';
import { startReorderOrder } from '@/lib/server/purchasing/reorderService';
import { formatZodError, reorderStartSchema } from '@/lib/server/purchasing/schemas';
import { canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * POST /api/admin/purchasing/reorder/start-order
 *
 * Opens one draft for the ticked items. The quantity is whatever the buyer
 * confirmed. A supplier minimum is returned as a warning and does not block.
 *
 * Permissions: purchasing:orders:write
 */
export const dynamic = 'force-dynamic';

export async function POST(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:write' });
  if (auth.error) return auth.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = reorderStartSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const { detail, warnings } = await startReorderOrder(parsed.data, auth.session, request);
    const includeRates = canReadPurchaseRates(auth.session.role);
    return apiOk(toOrderDetail(detail.order, detail.lines, { includeRates }), {
      status: 201,
      meta: { warnings },
    });
  } catch (error) {
    return errorResponse(error, 'Failed to start the order');
  }
}
