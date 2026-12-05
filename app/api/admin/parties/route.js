import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { createParty, listParties } from '@/lib/server/purchasing/partyService';
import {
  formatZodError,
  partyCreateSchema,
  partyListSchema,
} from '@/lib/server/purchasing/schemas';

/**
 * GET  /api/admin/parties  - party list (search, Suppliers filter, paging)
 * POST /api/admin/parties  - create a party
 *
 * Permissions:
 * GET: purchasing:parties:read (purchase, receiving, Super Admin)
 * POST: purchasing:parties:write
 */
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:parties:read' });
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const parsed = partyListSchema.safeParse(Object.fromEntries(searchParams));
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const { items, total, page, limit } = await listParties(parsed.data);
    return apiOk(items, { meta: pageMeta({ page, limit, total }) });
  } catch (error) {
    return errorResponse(error, 'Failed to load parties');
  }
}

export async function POST(request) {
  const auth = await requireAuth(request, { permission: 'purchasing:parties:write' });
  if (auth.error) return auth.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = partyCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const party = await createParty(parsed.data, auth.session, request);
    return apiOk(party, { status: 201 });
  } catch (error) {
    return errorResponse(error, 'Failed to create party');
  }
}
