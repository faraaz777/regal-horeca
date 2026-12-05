import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { addPartyProduct } from '@/lib/server/purchasing/partyService';
import { listPartyCatalog } from '@/lib/server/purchasing/purchaseHistoryService';
import { canReadPurchaseRates } from '@/lib/shared/permissions';
import {
  formatZodError,
  objectId,
  partyProductCreateSchema,
} from '@/lib/server/purchasing/schemas';

/**
 * GET  /api/admin/parties/[id]/products - items this party deals in, with the
 *      last order date and (rates permission only) the last rate paid
 * POST /api/admin/parties/[id]/products - mark an item (add or update the pair)
 *
 * Permissions: purchasing:parties:read to view, purchasing:parties:write to change.
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:parties:read' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid party id', { status: 400 });

  try {
    await connectToDatabase();
    const items = await listPartyCatalog(id.data, {
      includeRates: canReadPurchaseRates(auth.session.role),
    });
    return apiOk(items);
  } catch (error) {
    return errorResponse(error, 'Failed to load party items');
  }
}

export async function POST(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:parties:write' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid party id', { status: 400 });

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = partyProductCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const link = await addPartyProduct(id.data, parsed.data, auth.session, request);
    return apiOk(link, { status: 201 });
  } catch (error) {
    return errorResponse(error, 'Failed to save party item');
  }
}
