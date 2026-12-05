import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { getOrder, updateOrder } from '@/lib/server/purchasing/purchaseOrderService';
import { toOrderDetail } from '@/lib/server/purchasing/presenters';
import { formatZodError, objectId, orderUpdateSchema } from '@/lib/server/purchasing/schemas';
import { canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * GET   /api/admin/purchasing/orders/[id]
 * PATCH /api/admin/purchasing/orders/[id]
 *
 * A change to party, branch, quantity, unit, or rate on an approved order
 * sends it back to awaiting approval. Allowed only before the first receipt.
 */
export const dynamic = 'force-dynamic';

function rates(session) {
  return canReadPurchaseRates(session.role);
}

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid order id', { status: 400 });

  try {
    await connectToDatabase();
    const result = await getOrder(id.data);
    if (!result) return apiError('Order not found', { status: 404, code: 'NOT_FOUND' });
    return apiOk(toOrderDetail(result.order, result.lines, { includeRates: rates(auth.session) }));
  } catch (error) {
    return errorResponse(error, 'Failed to load the order');
  }
}

export async function PATCH(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:write' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid order id', { status: 400 });

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = orderUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await updateOrder(id.data, parsed.data, auth.session, request);
    return apiOk(toOrderDetail(result.order, result.lines, { includeRates: rates(auth.session) }));
  } catch (error) {
    return errorResponse(error, 'Failed to update the order');
  }
}
