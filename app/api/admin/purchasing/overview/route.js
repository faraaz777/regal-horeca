import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { getPurchasingOverview } from '@/lib/server/purchasing/overviewService';

/**
 * GET /api/admin/purchasing/overview
 *
 * Six counts. No rows, no rates.
 *
 * Permissions: purchasing:orders:read
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  try {
    await connectToDatabase();
    return apiOk(await getPurchasingOverview());
  } catch (error) {
    return errorResponse(error, 'Failed to load purchasing');
  }
}
