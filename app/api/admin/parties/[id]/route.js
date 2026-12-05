import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { deleteParty, getParty, updateParty } from '@/lib/server/purchasing/partyService';
import {
  formatZodError,
  objectId,
  partyUpdateSchema,
} from '@/lib/server/purchasing/schemas';

/**
 * GET   /api/admin/parties/[id] - party detail
 * PATCH /api/admin/parties/[id] - edit; only keys in the body change
 * DELETE /api/admin/parties/[id] - permanent delete when nothing refers to it
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:parties:read' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid party id', { status: 400 });

  try {
    await connectToDatabase();
    const party = await getParty(id.data);
    if (!party) return apiError('Party not found', { status: 404, code: 'NOT_FOUND' });
    return apiOk(party);
  } catch (error) {
    return errorResponse(error, 'Failed to load party');
  }
}

/**
 * DELETE /api/admin/parties/[id]
 *
 * Permanently deletes a party that no order, receipt, return, customer, or
 * child party refers to. Anything else gets 409 and should be deactivated.
 *
 * Permissions: purchasing:parties:delete (Super Admin only)
 */
export async function DELETE(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:parties:delete' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid party id', { status: 400 });

  try {
    await connectToDatabase();
    const result = await deleteParty(id.data, auth.session, request);
    return apiOk(result);
  } catch (error) {
    return errorResponse(error, 'Failed to delete party');
  }
}

export async function PATCH(request, { params }) {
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

  const parsed = partyUpdateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const party = await updateParty(id.data, parsed.data, auth.session, request);
    return apiOk(party);
  } catch (error) {
    return errorResponse(error, 'Failed to update party');
  }
}
