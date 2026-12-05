import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { toPutAway } from '@/lib/server/purchasing/presenters';
import { postPutAway } from '@/lib/server/purchasing/putAwayService';
import { formatZodError, putAwayCreateSchema } from '@/lib/server/purchasing/schemas';

/**
 * POST /api/admin/inventory/receiving/put-away
 *
 * Puts received purchase goods on racks. This adds the stock. Quantity cannot
 * exceed what is still waiting on the line, and every rack must be in the
 * order's branch. The same clientRequestId does not stock the goods twice.
 *
 * Permissions:
 * inventory:receiving:write (Inventory Manager, Super Admin)
 */
export const dynamic = 'force-dynamic';

export async function POST(request) {
  const auth = await requireAuth(request, { permission: 'inventory:receiving:write' });
  if (auth.error) return auth.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = putAwayCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await postPutAway(parsed.data, auth.session, request);
    return apiOk(toPutAway(result.row), {
      status: result.replayed ? 200 : 201,
      meta: { replayed: result.replayed },
    });
  } catch (error) {
    return errorResponse(error, 'Failed to put the goods away');
  }
}
