import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { checkBackup } from '@/lib/server/backup/backupService';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/admin/backups/[name]/verify
 * Compares stored counts with what was recorded (integrity) and with the live
 * database (drift). Read-only. Super admin only.
 */
export async function POST(request, { params }) {
  const auth = await requireAuth(request, { roles: ['super_admin'] });
  if (auth.error) return auth.error;

  try {
    const result = await checkBackup({ name: decodeURIComponent(params.name) });
    return NextResponse.json(result);
  } catch (error) {
    console.error('Backup verify error:', error);
    const status = /Not a backup database name|unfinished/.test(error.message) ? 400 : 500;
    return NextResponse.json({ error: error.message || 'Could not verify backup' }, { status });
  }
}
