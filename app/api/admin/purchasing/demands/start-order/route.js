import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { startOrderFromDemands } from '@/lib/server/purchasing/demandService';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { toOrderDetail } from '@/lib/server/purchasing/presenters';
import { demandStartSchema, formatZodError } from '@/lib/server/purchasing/schemas';
import { canReadPurchaseRates } from '@/lib/shared/permissions';

/**
 * POST /api/admin/purchasing/demands/start-order
 *
 * Opens one draft for the quantities chosen. The same item becomes one
 * line. An open request is approved by being placed on the draft.
 *
 * Permissions: purchasing:orders:write
 * Rates are omitted without purchasing:rates:read.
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

  const parsed = demandStartSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await startOrderFromDemands(parsed.data, auth.session, request);
    const includeRates = canReadPurchaseRates(auth.session.role);
    return apiOk(toOrderDetail(result.order, result.lines, { includeRates }), { status: 201 });
  } catch (error) {
    return errorResponse(error, 'Failed to start the order');
  }
}
