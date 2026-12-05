import { connectToDatabase } from '@/lib/db/connect';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { apiError, apiOk, pageMeta } from '@/lib/server/http/apiResponse';
import { errorResponse } from '@/lib/server/purchasing/errors';
import { listReceipts, postReceipt } from '@/lib/server/purchasing/receivingService';
import { toGoodsReceipt } from '@/lib/server/purchasing/presenters';
import {
  formatZodError,
  objectId,
  receiptCreateSchema,
  receiptListSchema,
} from '@/lib/server/purchasing/schemas';

/**
 * GET  /api/admin/purchasing/orders/[id]/receipts
 * POST /api/admin/purchasing/orders/[id]/receipts
 *
 * A receipt is posted once. The same clientRequestId returns the first
 * receipt and does not add the stock again. Accepted quantity cannot exceed
 * what the line still expects. A receipt adds no stock: accepted goods wait in
 * receiving until inventory puts them on a rack.
 *
 * Permissions:
 * Read: purchasing:orders:read
 * Post: purchasing:receipts:write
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
    const result = await listReceipts(id.data, parsed.data);
    if (!result) return apiError('Order not found', { status: 404, code: 'NOT_FOUND' });
    return apiOk(
      result.rows.map(toGoodsReceipt),
      { meta: pageMeta({ page: parsed.data.page, limit: parsed.data.limit, total: result.total }) }
    );
  } catch (error) {
    return errorResponse(error, 'Failed to load receipts');
  }
}

export async function POST(request, { params }) {
  const auth = await requireAuth(request, { permission: 'purchasing:receipts:write' });
  if (auth.error) return auth.error;

  const id = objectId.safeParse(params.id);
  if (!id.success) return apiError('Invalid order id', { status: 400 });

  let body;
  try {
    body = await request.json();
  } catch {
    return apiError('Request body must be JSON');
  }

  const parsed = receiptCreateSchema.safeParse(body);
  if (!parsed.success) return apiError(formatZodError(parsed.error));

  try {
    await connectToDatabase();
    const result = await postReceipt(id.data, parsed.data, auth.session, request);
    return apiOk(toGoodsReceipt(result.receipt), {
      status: result.replayed ? 200 : 201,
      meta: { replayed: result.replayed },
    });
  } catch (error) {
    return errorResponse(error, 'Failed to post the receipt');
  }
}
