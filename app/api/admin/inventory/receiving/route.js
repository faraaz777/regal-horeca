import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { toWaitingRow } from '@/lib/server/purchasing/presenters';
import { listWaiting } from '@/lib/server/purchasing/putAwayService';
import { formatZodError, waitingListSchema } from '@/lib/server/purchasing/schemas';

/**
 * GET /api/admin/inventory/receiving
 *
 * Purchase goods that were received and are waiting for a rack, oldest first.
 * Paginated; carries no rates.
 *
 * Permissions:
 * inventory:receiving:write (Inventory Manager, Super Admin)
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'inventory:receiving:write' });
  if (auth.error) return auth.error;

  const parsed = waitingListSchema.safeParse({
    page: request.nextUrl.searchParams.get('page') || undefined,
    limit: request.nextUrl.searchParams.get('limit') || undefined,
  });
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await listWaiting(parsed.data);
    return apiOk(result.rows.map(toWaitingRow), {
      meta: pageMeta({ page: parsed.data.page, limit: parsed.data.limit, total: result.total }),
    });
  } catch (error) {
    return errorResponse(error, 'Failed to load the receiving list');
  }
}
