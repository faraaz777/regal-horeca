import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import {
  removePartyProduct,
  updatePartyProduct,
} from '@/lib/server/purchasing/partyService';
import {
  formatZodError,
  objectId,
  partyProductUpdateSchema,
} from '@/lib/server/purchasing/schemas';

/**
 * PATCH  /api/admin/parties/[id]/products/[linkId] - change terms or preferred mark
 * DELETE /api/admin/parties/[id]/products/[linkId] - remove the "deals in" mark
 *
 * Removing the mark never changes purchase history.
 */
export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:parties:write' });
  if (auth.error) return auth.error;

  const partyId = objectId.safeParse(params.id);
  const linkId = objectId.safeParse(params.linkId);
  if (!partyId.success || !linkId.success) return apiError('Invalid id', { status: 400 });

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = partyProductUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const link = await updatePartyProduct(partyId.data, linkId.data, parsed.data, auth.session, request);
    return apiOk(link);
  } catch (error) {
    return errorResponse(error, 'Failed to update party item');
  }
}

export async function DELETE(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:parties:write' });
  if (auth.error) return auth.error;

  const partyId = objectId.safeParse(params.id);
  const linkId = objectId.safeParse(params.linkId);
  if (!partyId.success || !linkId.success) return apiError('Invalid id', { status: 400 });

  try {
    await connectToDatabase();
    const removed = await removePartyProduct(partyId.data, linkId.data, auth.session, request);
    return apiOk(removed);
  } catch (error) {
    return errorResponse(error, 'Failed to remove party item');
  }
}
