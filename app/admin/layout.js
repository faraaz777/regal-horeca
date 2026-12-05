'use client';

import { usePathname } from 'next/navigation';
import { SWRConfig } from 'swr';
import AdminShell from '@/components/admin/AdminShell';
import { adminLiveConfig } from '@/lib/hooks/useSWRConfig';

export default function AdminLayout({ children }) {
  const pathname = usePathname();

  if (pathname?.startsWith('/admin/login') || pathname?.startsWith('/admin/change-password')) {
    return children;
  }

  return (
    <SWRConfig value={adminLiveConfig}>
      <AdminShell>{children}</AdminShell>
    </SWRConfig>
  );
}
