import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/connect';
import User from '@/lib/server/models/User';
import { signAccessToken, ACCESS_MAX_AGE_SECONDS } from '@/lib/server/auth/jwt';
import { rotateRefreshToken } from '@/lib/server/auth/refreshToken';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/mobile/refresh
 * Body: { refreshToken: string }
 *
 * Rotates refresh token and returns new access + refresh tokens in JSON
 * for native APK clients (cookie path /api/auth is awkward for React Native).
 */
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const oldToken = String(body?.refreshToken || '').trim();
    if (!oldToken) {
      return NextResponse.json({ error: 'refreshToken is required' }, { status: 400 });
    }

    const rotated = await rotateRefreshToken(oldToken, {
      userAgent: request.headers.get('user-agent') || '',
    });

    if (!rotated) {
      return NextResponse.json({ error: 'Session expired' }, { status: 401 });
    }

    await connectToDatabase();
    const user = await User.findById(rotated.userId).lean();
    if (!user || !user.isActive) {
      return NextResponse.json({ error: 'User inactive' }, { status: 401 });
    }

    const accessToken = await signAccessToken({
      userId: user._id,
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
      email: user.email,
      name: user.name,
    });

    return NextResponse.json({
      success: true,
      accessToken,
      refreshToken: rotated.newToken,
      expiresIn: ACCESS_MAX_AGE_SECONDS,
      user: {
        id: String(user._id),
        email: user.email,
        name: user.name,
        role: user.role,
        mustChangePassword: Boolean(user.mustChangePassword),
      },
    });
  } catch (error) {
    console.error('Mobile auth refresh error:', error);
    return NextResponse.json({ error: 'Refresh failed' }, { status: 500 });
  }
}
