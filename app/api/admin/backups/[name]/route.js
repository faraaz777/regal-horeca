import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth/requireAuth';
import { removeBackup } from '@/lib/server/backup/backupService';

export const dynamic = 'force-dynamic';

/** DELETE /api/admin/backups/[name] — drop one backup database. Super admin only. */
export async function DELETE(request, { params }) {
  const auth = await requireAuth(request, { roles: ['super_admin'] });
  if (auth.error) return auth.error;

  try {
    await removeBackup({ name: decodeURIComponent(params.name), actor: auth.session, request });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Backup delete error:', error);
    const status = /Not a backup database name/.test(error.message) ? 400 : 500;
    return NextResponse.json({ error: error.message || 'Could not delete backup' }, { status });
  }
}
