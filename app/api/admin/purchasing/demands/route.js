import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { createDemand, listDemands } from '@/lib/server/purchasing/demandService';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { demandCreateSchema, demandListSchema, formatZodError } from '@/lib/server/purchasing/schemas';

/**
 * GET  /api/admin/purchasing/demands - request list
 * POST /api/admin/purchasing/demands - raise a request
 *
 * Permissions:
 * GET: purchasing:demands:read, or purchasing:demands:create for the caller's own rows
 * POST: purchasing:demands:create
 *
 * Sales and inventory do not receive demands:read, so the list is limited
 * to the person asking. Purchase sees every request.
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, {
    permissions: ['purchasing:demands:read', 'purchasing:demands:create'],
  });
  if (auth.error) return auth.error;

  const parsed = demandListSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const { items, total, page, limit, byStatus } = await listDemands(parsed.data, auth.session);
    return apiOk(items, { meta: { ...pageMeta({ page, limit, total }), counts: byStatus } });
  } catch (error) {
    return errorResponse(error, 'Failed to load requests');
  }
}

export async function POST(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:demands:create' });
  if (auth.error) return auth.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = demandCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const demand = await createDemand(parsed.data, auth.session, request);
    return apiOk(demand, { status: 201 });
  } catch (error) {
    return errorResponse(error, 'Failed to save the request');
  }
}
