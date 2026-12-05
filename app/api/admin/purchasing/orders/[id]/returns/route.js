import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { listReturns, postReturn } from '@/lib/server/purchasing/receivingService';
import { toPurchaseReturn } from '@/lib/server/purchasing/presenters';
import {
  formatZodError,
  objectId,
  receiptListSchema,
  returnCreateSchema,
} from '@/lib/server/purchasing/schemas';

/**
 * GET  /api/admin/purchasing/orders/[id]/returns
 * POST /api/admin/purchasing/orders/[id]/returns
 *
 * A return removes sellable stock from the rack the receiver picks. When a
 * replacement is expected, that quantity is owed again and the order stays
 * open. The same clientRequestId does not remove the stock twice.
 *
 * Permissions:
 * Read: purchasing:orders:read
 * Post: purchasing:returns:write (purchase and Super Admin; not Receiving)
 */
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:orders:read' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid order id', { status: 400 });

  const parsed = receiptListSchema.safeParse({
    page: request.nextUrl.searchParams.get('page') || undefined,
    limit: request.nextUrl.searchParams.get('limit') || undefined,
  });
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await listReturns(id.data, parsed.data);
    if (!result) return apiError('Order not found', { status: 404, code: 'NOT_FOUND' });
    return apiOk(
      result.rows.map(toPurchaseReturn),
      { meta: pageMeta({ page: parsed.data.page, limit: parsed.data.limit, total: result.total }) }
    );
  } catch (error) {
    return errorResponse(error, 'Failed to load returns');
  }
}

export async function POST(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:returns:write' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid order id', { status: 400 });

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = returnCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await postReturn(id.data, parsed.data, auth.session, request);
    return apiOk(toPurchaseReturn(result.row), {
      status: result.replayed ? 200 : 201,
      meta: { replayed: result.replayed },
    });
  } catch (error) {
    return errorResponse(error, 'Failed to post the return');
  }
}
