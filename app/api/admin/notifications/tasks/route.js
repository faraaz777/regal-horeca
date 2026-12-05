import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { countTasks, listTasks } from '@/lib/server/purchasing/taskService';

/**
 * GET /api/admin/notifications/tasks
 * GET /api/admin/notifications/tasks?summary=1
 *
 * What needs Super Admin's action right now, read live from orders, order
 * lines and requests. `summary=1` returns only the counts for the sidebar
 * badge, so the badge poll does not load order rows.
 *
 * Each list is capped at 50. The counts are the true totals, so the page can
 * say "50 of 63" instead of hiding the rest.
 *
 * Permissions:
 * Approve purchase orders (Super Admin)
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:approve' });
  if (auth.error) return auth.error;

  try {
    await connectToDatabase();
    if (request.nextUrl.searchParams.get('summary') === '1') {
      return apiOk({ counts: await countTasks() });
    }
    return apiOk(await listTasks());
  } catch (error) {
    return errorResponse(error, 'Failed to load tasks');
  }
}
