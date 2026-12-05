import { connectToDatabase } from '@/lib/db/connect';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { runDeliveryReminders } from '@/lib/server/purchasing/deliveryService';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * GET /api/admin/purchasing/jobs/delivery-reminders
 *
 * Daily job. Writes one overdue notice for Super Admin, for the India
 * calendar day. The same day does not write it again. Due today and
 * below-minimum stay on their own pages; they are not an inbox item.
 *
 * Auth: Authorization Bearer CRON_SECRET, or ?secret=
 * Schedule: vercel.json, 08:00 India (02:30 UTC).
 */

function cronAuthorized(request) {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header = request.headers.get('authorization') || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const querySecret = new URL(request.url).searchParams.get('secret') || '';
  return bearer === expected || querySecret === expected;
}

export async function GET(request) {
  if (!cronAuthorized(request)) {
    return apiError('Unauthorized', { status: 401, code: 'UNAUTHORIZED' });
  }

  try {
    await connectToDatabase();
    const deliveries = await runDeliveryReminders();
    return apiOk(deliveries);
  } catch (error) {
    console.error('Delivery reminders failed', error);
    return apiError('Delivery reminders failed', { status: 500, code: 'INTERNAL' });
  }
}
