import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import {
  approveOrder,
  cancelOrder,
  placeOrder,
  sendBackOrder,
  submitOrder,
} from '@/lib/server/purchasing/purchaseOrderService';
import { toOrderDetail } from '@/lib/server/purchasing/presenters';
import {
  formatZodError,
  objectId,
  orderApproveSchema,
  orderCancelSchema,
  orderSendBackSchema,
} from '@/lib/server/purchasing/schemas';
import { canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * POST /api/admin/purchasing/orders/[id]/actions
 *
 * Body: { action: 'submit' | 'approve' | 'place' | 'send_back' | 'cancel', comment?, reason?, lines? }
 *
 * Approve and send-back are Super Admin only, and the screen for them is
 * Notifications. Place, submit, and cancel are the buyer's actions.
 */
export const dynamic = 'force-dynamic';

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function POST(request, { params }) {
  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid order id', { status: 400 });

  const body = await readBody(request);
  if (!body) return apiError('Request body must be JSON');

  const action = body.action;
  const permission =
    action === 'approve' || action === 'send_back'
      ? 'purchasing:orders:approve'
      : 'purchasing:orders:write';
  const auth = await requireAuth(request, { permission });
  if (auth.error) return auth.error;

  try {
    await connectToDatabase();
    let result;
    if (action === 'submit') {
      result = await submitOrder(id.data, auth.session, request);
    } else if (action === 'approve') {
      const parsed = orderApproveSchema.safeParse(body);
      if (!parsed.success) return apiError(formatZodError(parsed.error));
      result = await approveOrder(id.data, parsed.data.lines, auth.session, request);
    } else if (action === 'place') {
      result = await placeOrder(id.data, auth.session, request);
    } else if (action === 'send_back') {
      const parsed = orderSendBackSchema.safeParse(body);
      if (!parsed.success) return apiError(formatZodError(parsed.error));
      result = await sendBackOrder(id.data, parsed.data.comment, auth.session, request);
    } else if (action === 'cancel') {
      const parsed = orderCancelSchema.safeParse(body);
      if (!parsed.success) return apiError(formatZodError(parsed.error));
      result = await cancelOrder(id.data, parsed.data.reason, auth.session, request);
    } else {
      return apiError('Unknown action', { status: 400 });
    }

    const includeRates = canReadPurchaseRates(auth.session.role);
    return apiOk(toOrderDetail(result.order, result.lines, { includeRates }));
  } catch (error) {
    return errorResponse(error, 'Could not update the order');
  }
}
