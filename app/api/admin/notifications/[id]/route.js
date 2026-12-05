import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { objectId } from '@/lib/server/purchasing/schemas';
import { markNotificationRead } from '@/lib/server/notifications/notificationService';

/**
 * PATCH /api/admin/notifications/[id]
 *
 * Marks one of the signed-in user's notices read. A missing row, or one
 * that belongs to someone else, is a 404.
 *
 * Permissions: any signed-in admin user.
 */
export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid notification', { status: 400 });

  try {
    await connectToDatabase();
    const row = await markNotificationRead(auth.session.userId, id.data);
    if (!row) return apiError('Notification not found', { status: 404, code: 'NOT_FOUND' });
    return apiOk({
      id: String(row._id),
      readAt: row.readAt ? new Date(row.readAt).toISOString() : null,
    });
  } catch (error) {
    return errorResponse(error, 'Failed to update the notification');
  }
}
