import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { rescheduleLine } from '@/lib/server/purchasing/receivingService';
import { toOrderDetail } from '@/lib/server/purchasing/presenters';
import { formatZodError, objectId, rescheduleSchema } from '@/lib/server/purchasing/schemas';
import { canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * POST /api/admin/purchasing/orders/[id]/lines/[lineId]/reschedule
 *
 * Moves the next delivery date of one open line. The first date is kept as
 * the original. This does not withdraw approval.
 *
 * Permissions: purchasing:deliveries:manage (purchase and Super Admin).
 * Receiving records what arrives but cannot change what the supplier
 * promised.
 */
export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:deliveries:manage' });
  if (auth.error) return auth.error;

  const orderId = objectId.safeParse(params.id);
  const lineId = objectId.safeParse(params.lineId);
  if (!orderId.success || !lineId.success) return apiError('Invalid id', { status: 400 });

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = rescheduleSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await rescheduleLine(orderId.data, lineId.data, parsed.data, auth.session, request);
    return apiOk(
      toOrderDetail(result.order, result.lines, {
        includeRates: canReadPurchaseRates(auth.session.role),
      })
    );
  } catch (error) {
    return errorResponse(error, 'Failed to move the delivery date');
  }
}
