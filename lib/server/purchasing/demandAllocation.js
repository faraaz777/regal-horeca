import 'server-only';

import PurchaseDemand from '@/lib/models/PurchaseDemand';
import { notifyUsers } from '@/lib/server/notifications/notificationService';
import { demandStatus } from '@/lib/shared/purchaseMath';

/**
 * Applies cover and receipt changes to requirement rows.
 *
 * Order and receiving services call this inside their transaction. It updates
 * the request quantities only. The requester reads the request; this does not
 * write a notification.
 */

function floorStatus(status) {
  if (status === 'rejected' || status === 'on_hold' || status === 'open') return status;
  return 'approved';
}

export async function applyAllocationDeltas(deltas, session) {
  const grouped = new Map();
  for (const row of deltas || []) {
    const key = String(row.demandId || '');
    if (!key) continue;
    const current = grouped.get(key) || { released: 0, received: 0 };
    current.released += Number(row.released) || 0;
    current.received += Number(row.received) || 0;
    grouped.set(key, current);
  }

  /**
   * The request itself is the record the requester watches. Progress is not
   * also written to Notifications, which is Super Admin's decision inbox.
   */
  for (const [id, delta] of grouped) {
    if (!delta.released && !delta.received) continue;
    const demand = await PurchaseDemand.findById(id).session(session);
    if (!demand) continue;
    const before = demand.status;
    demand.allocatedQty = Math.max(0, Number(demand.allocatedQty) - delta.released);
    demand.receivedQty = Math.max(0, Number(demand.receivedQty) + delta.received);
    demand.status = demandStatus({
      status: floorStatus(before),
      qty: demand.qty,
      allocatedQty: demand.allocatedQty,
      receivedQty: demand.receivedQty,
    });
    await demand.save({ session });
  }
  return [];
}

export async function flushDemandNotices(notices) {
  try {
    for (const notice of notices || []) {
      if (!notice?.userIds?.length) continue;
      await notifyUsers(notice.userIds, notice);
    }
  } catch (error) {
    console.error('Demand notification failed', { message: error?.message });
  }
}
