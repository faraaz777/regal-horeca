import 'server-only';

import PurchaseDemand from '@/lib/models/PurchaseDemand';
import PurchaseOrder from '@/lib/models/PurchaseOrder';
import PurchaseOrderLine from '@/lib/models/PurchaseOrderLine';
import { countBelowMinimum } from '@/lib/server/purchasing/reorderService';
import { businessToday } from '@/lib/shared/purchaseMath';
import { DEMAND_STATUS, PURCHASE_ORDER_STATUS } from '@/lib/shared/purchasingConstants';

/**
 * Purchasing Overview
 *
 * Six counts for the purchasing home. Five are index reads: order status,
 * open lines by date, and request status. Below minimum reuses the reorder
 * list, because that figure is on-hand plus on-order and is not one index.
 *
 * Does not load the rows behind the counts. Each count links to the list
 * that already applies the same filter.
 */

export async function getPurchasingOverview() {
  const today = businessToday();
  const [awaitingApproval, openOrders, overdue, dueToday, requestsToReview, belowMinimum] = await Promise.all([
    PurchaseOrder.countDocuments({ status: PURCHASE_ORDER_STATUS.SUBMITTED }),
    PurchaseOrder.countDocuments({
      status: { $in: [PURCHASE_ORDER_STATUS.PLACED, PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED] },
    }),
    PurchaseOrderLine.countDocuments({
      isOpen: true,
      nextDeliveryDate: { $lt: today, $ne: null },
    }),
    PurchaseOrderLine.countDocuments({ isOpen: true, nextDeliveryDate: today }),
    PurchaseDemand.countDocuments({ status: DEMAND_STATUS.OPEN }),
    countBelowMinimum(),
  ]);

  return {
    awaitingApproval,
    openOrders,
    overdue,
    dueToday,
    requestsToReview,
    belowMinimum,
  };
}
