'use client';

import useSWR from 'swr';
import { adminJson } from '@/lib/client/adminFetch';
import { canApprovePurchaseOrders, hasPermission } from '@/lib/shared/permissions';

/**
 * Screen gating only. The server enforces every permission again on each
 * request, so hiding a button here is never the security boundary.
 *
 * Uses the same SWR key as AdminShell so the role is fetched once.
 * Focus refresh stays off: this hook is on every purchasing screen, and a
 * role change can wait for the next full load. The server still checks
 * the real permission on every write.
 */
export function usePurchasingAccess() {
  const { data } = useSWR('/api/auth/me', (url) => adminJson(url), {
    revalidateOnFocus: false,
    dedupingInterval: 60000,
  });
  const role = data?.user?.role || '';
  return {
    role,
    canReadParties: hasPermission(role, 'purchasing:parties:read'),
    canWriteParties: hasPermission(role, 'purchasing:parties:write'),
    canDeleteParties: hasPermission(role, 'purchasing:parties:delete'),
    canReadRates: hasPermission(role, 'purchasing:rates:read'),
    canReadOrders: hasPermission(role, 'purchasing:orders:read'),
    canWriteOrders: hasPermission(role, 'purchasing:orders:write'),
    canApproveOrders: canApprovePurchaseOrders(role),
    canWriteReceipts: hasPermission(role, 'purchasing:receipts:write'),
    canWriteReturns: hasPermission(role, 'purchasing:returns:write'),
    canManageDeliveries: hasPermission(role, 'purchasing:deliveries:manage'),
    canPutAway: hasPermission(role, 'inventory:receiving:write'),
    canReadDemands: hasPermission(role, 'purchasing:demands:read'),
    canReviewDemands: hasPermission(role, 'purchasing:demands:review'),
    canCreateDemands: hasPermission(role, 'purchasing:demands:create'),
    loaded: Boolean(data?.user),
  };
}
