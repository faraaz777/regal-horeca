import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { reviewDemand } from '@/lib/server/purchasing/demandService';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { demandReviewSchema, formatZodError } from '@/lib/server/purchasing/schemas';

/**
 * POST /api/admin/purchasing/demands/:id/review
 *
 * Approve, hold, or reject. Hold and reject need a note, and neither is
 * allowed once some of the quantity is on an order.
 *
 * Permissions: purchasing:demands:review
 */
export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:demands:review' });
  if (auth.error) return auth.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = demandReviewSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const demand = await reviewDemand(params.id, parsed.data, auth.session, request);
    return apiOk(demand);
  } catch (error) {
    return errorResponse(error, 'Failed to review the request');
  }
}
