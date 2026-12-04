import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { getBackupOverview, requestBackupRun } from '@/lib/server/backup/backupService';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * GET  /api/admin/backups — settings, health, backups, run history, live job.
 * POST /api/admin/backups — start a backup now.
 * Super admin only.
 */
export async function GET(request) {
  const auth = await requireAuth(request, { roles: ['super_admin'] });
  if (auth.error) return auth.error;

  try {
    return NextResponse.json(await getBackupOverview());
  } catch (error) {
    console.error('Backups overview error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load backups' }, { status: 500 });
  }
}

export async function POST(request) {
  const auth = await requireAuth(request, { roles: ['super_admin'] });
  if (auth.error) return auth.error;

  try {
    const result = await requestBackupRun({ actor: auth.session, request });
    return NextResponse.json({ success: true, ...result }, { status: 202 });
  } catch (error) {
    console.error('Backup start error:', error);
    return NextResponse.json(
      { error: error.message || 'Could not start backup' },
      { status: error.status || 500 }
    );
  }
}
