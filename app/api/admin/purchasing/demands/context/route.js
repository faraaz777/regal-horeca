import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { getDemandContext } from '@/lib/server/purchasing/demandService';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { demandContextSchema, formatZodError } from '@/lib/server/purchasing/schemas';

/**
 * GET /api/admin/purchasing/demands/context
 *
 * On hand, on order, and other open requests for one item.
 * No prices. Sales may call this with purchasing:demands:create.
 *
 * Permissions: purchasing:demands:create or purchasing:demands:read
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, {
    permissions: ['purchasing:demands:create', 'purchasing:demands:read'],
  });
  if (auth.error) return auth.error;

  const parsed = demandContextSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    return apiOk(await getDemandContext(parsed.data.productId));
  } catch (error) {
    return errorResponse(error, 'Failed to load the item');
  }
}
