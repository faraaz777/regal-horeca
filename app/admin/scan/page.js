'use client';

import useSWR from 'swr';
import ProductScanner from '@/components/admin/scan/ProductScanner';
import { adminJson } from '@/lib/client/adminFetch';
import { hasAnyPermission } from '@/lib/shared/permissions';

const fetcher = (url) => adminJson(url);

export default function AdminScanPage() {
  const { data: meData } = useSWR('/api/auth/me', fetcher, { revalidateOnFocus: false });
  const role = meData?.user?.role;
  const canView = hasAnyPermission(role, ['inventory:read', 'products:read']);

  if (meData && !canView) {
    return (
      <div className="p-8 text-center text-gray-500">
        You do not have permission to use the product scanner.
      </div>
    );
  }

  return <ProductScanner />;
}
