import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { getDemand } from '@/lib/server/purchasing/demandService';
import { errorResponse } from '@/lib/server/purchasing/errors';

/**
 * GET /api/admin/purchasing/demands/:id
 *
 * One request. Sales and inventory only receive their own.
 *
 * Permissions: purchasing:demands:read or purchasing:demands:create
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, {
    permissions: ['purchasing:demands:read', 'purchasing:demands:create'],
  });
  if (auth.error) return auth.error;

  try {
    await connectToDatabase();
    const demand = await getDemand(params.id, auth.session);
    if (!demand) return apiError('Request not found', { status: 404, code: 'NOT_FOUND' });
    return apiOk(demand);
  } catch (error) {
    return errorResponse(error, 'Failed to load the request');
  }
}
