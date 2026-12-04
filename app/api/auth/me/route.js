import { NextResponse } from 'next/server';
import { requireAuth, getAccessTokenFromRequest } from '@/lib/server/auth/requireAuth';
import { verifyAccessToken } from '@/lib/server/auth/jwt';
import { isSalesFloorRole } from '@/lib/shared/roles';

/**
 * GET /api/auth/me
 *
 * Current session from access token, re-checked against the User row
 * (active + tokenVersion). Allowed during forced password change.
 */
export async function GET(request) {
  const auth = await requireAuth(request, { allowMustChangePassword: true });
  if (auth.error) return auth.error;

  const { session } = auth;

  /**
   * The phone uses this to sign itself out when the 8-hour access
   * token ends, even if the tab stays open on the counter.
   */
  let sessionExpiresAt = null;
  if (isSalesFloorRole(session.role)) {
    const payload = await verifyAccessToken(getAccessTokenFromRequest(request));
    if (payload?.exp) sessionExpiresAt = payload.exp * 1000;
  }

  return NextResponse.json({
    success: true,
    user: {
      id: session.userId,
      email: session.email,
      name: session.name,
      role: session.role,
      mustChangePassword: Boolean(session.mustChangePassword),
    },
    sessionExpiresAt,
  });
}
