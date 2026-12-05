import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { createOrder, listOrders } from '@/lib/server/purchasing/purchaseOrderService';
import { toOrderDetail, toOrderSummary } from '@/lib/server/purchasing/presenters';
import {
  formatZodError,
  orderCreateSchema,
  orderListSchema,
} from '@/lib/server/purchasing/schemas';
import { canApprovePurchaseOrders, canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * GET  /api/admin/purchasing/orders - order list, urgent first while awaiting approval
 * POST /api/admin/purchasing/orders - save a draft
 *
 * Permissions:
 * GET: purchasing:orders:read
 * POST: purchasing:orders:write
 * Rates are omitted without purchasing:rates:read.
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const parsed = orderListSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const includeRates = canReadPurchaseRates(auth.session.role);
    /**
     * Super Admin sees every status tab. A buyer sees only their own orders
     * in those tabs. A dev session has no user id, so it is not filtered
     * down to an empty list.
     */
    const seesEveryTab = canApprovePurchaseOrders(auth.session.role);
    const ownerId =
      seesEveryTab || !mongoose.isValidObjectId(auth.session.userId) ? null : auth.session.userId;
    const { items, total, page, limit, byStatus } = await listOrders({ ...parsed.data, ownerId });
    return apiOk(
      items.map((row) => toOrderSummary(row, { includeRates })),
      { meta: { ...pageMeta({ page, limit, total }), counts: byStatus } }
    );
  } catch (error) {
    return errorResponse(error, 'Failed to load orders');
  }
}

export async function POST(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:write' });
  if (auth.error) return auth.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = orderCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await createOrder(parsed.data, auth.session, request);
    const includeRates = canReadPurchaseRates(auth.session.role);
    return apiOk(toOrderDetail(result.order, result.lines, { includeRates }), { status: 201 });
  } catch (error) {
    return errorResponse(error, 'Failed to save the order');
  }
}
