import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { formatZodError, notificationListSchema } from '@/lib/server/purchasing/schemas';
import { listNotifications, markAllNotificationsRead } from '@/lib/server/notifications/notificationService';

/**
 * GET  /api/admin/notifications
 * POST /api/admin/notifications
 *
 * The inbox of the signed-in user. POST marks every row of theirs read.
 * Another user's rows are never returned.
 *
 * Permissions: any signed-in admin user. The sidebar shows the link only
 * to roles that can receive purchasing notices.
 */
export const dynamic = 'force-dynamic';

function toNotification(row) {
  return {
    id: String(row._id),
    type: row.type || '',
    title: row.title || '',
    body: row.body || '',
    link: row.link || '',
    readAt: row.readAt ? new Date(row.readAt).toISOString() : null,
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
  };
}

export async function GET(request) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;

  const parsed = notificationListSchema.safeParse({
    page: request.nextUrl.searchParams.get('page') || undefined,
    limit: request.nextUrl.searchParams.get('limit') || undefined,
  });
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await listNotifications(auth.session.userId, parsed.data);
    return apiOk(result.rows.map(toNotification), {
      meta: {
        ...pageMeta({ page: parsed.data.page, limit: parsed.data.limit, total: result.total }),
        unread: result.unread,
      },
    });
  } catch (error) {
    return errorResponse(error, 'Failed to load notifications');
  }
}

export async function POST(request) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;

  try {
    await connectToDatabase();
    const updated = await markAllNotificationsRead(auth.session.userId);
    return apiOk({ updated });
  } catch (error) {
    return errorResponse(error, 'Failed to mark notifications read');
  }
}
