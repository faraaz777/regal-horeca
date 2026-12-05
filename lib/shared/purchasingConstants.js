/**
 * Purchasing vocabulary shared by server services and admin screens.
 *
 * Status strings are stored in MongoDB. Renaming one is a data migration,
 * so add new values rather than editing existing ones.
 */

/**
 * Order lifecycle. Super Admin approval is the only way into `approved`:
 * an order in `draft` or `submitted` does not count as placed for stock,
 * supplier history, or the delivery calendar.
 */
export const PURCHASE_ORDER_STATUS = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  /**
   * Budget approval. The supplier has not been told yet. Receiving and
   * price history wait for `placed`.
   */
  APPROVED: 'approved',
  PLACED: 'placed',
  PARTIALLY_RECEIVED: 'partially_received',
  CLOSED: 'closed',
  CANCELLED: 'cancelled',
};

export const PURCHASE_ORDER_STATUSES = Object.values(PURCHASE_ORDER_STATUS);

/**
 * Only a placed order can take goods. `approved` is a budget decision and the
 * supplier has not been told yet, so a receipt against it would arrive before
 * the order exists.
 *
 * Server receiving, the Receive button, and the Receive page all read this one
 * list. Keeping three copies is how the Receive page once rejected placed
 * orders while the button still showed.
 */
export const RECEIVABLE_ORDER_STATUSES = [
  PURCHASE_ORDER_STATUS.PLACED,
  PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED,
];

export const PURCHASE_ORDER_STATUS_LABELS = {
  [PURCHASE_ORDER_STATUS.DRAFT]: 'Draft',
  [PURCHASE_ORDER_STATUS.SUBMITTED]: 'Awaiting approval',
  [PURCHASE_ORDER_STATUS.APPROVED]: 'Approved',
  [PURCHASE_ORDER_STATUS.PLACED]: 'Placed',
  [PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED]: 'Partly received',
  [PURCHASE_ORDER_STATUS.CLOSED]: 'Closed',
  [PURCHASE_ORDER_STATUS.CANCELLED]: 'Cancelled',
};

/**
 * Purchase requirement lifecycle (raised by sales or inventory).
 * `approved` means the requirement is accepted for buying, not that an order
 * exists. Allocation to an order moves it to partly_ordered / ordered.
 */
export const DEMAND_STATUS = {
  OPEN: 'open',
  APPROVED: 'approved',
  ON_HOLD: 'on_hold',
  REJECTED: 'rejected',
  PARTLY_ORDERED: 'partly_ordered',
  ORDERED: 'ordered',
  RECEIVED: 'received',
};

export const DEMAND_STATUSES = Object.values(DEMAND_STATUS);

export const DEMAND_STATUS_LABELS = {
  [DEMAND_STATUS.OPEN]: 'Open',
  [DEMAND_STATUS.APPROVED]: 'Approved',
  [DEMAND_STATUS.ON_HOLD]: 'On hold',
  [DEMAND_STATUS.REJECTED]: 'Rejected',
  [DEMAND_STATUS.PARTLY_ORDERED]: 'Partly ordered',
  [DEMAND_STATUS.ORDERED]: 'Ordered',
  [DEMAND_STATUS.RECEIVED]: 'Received',
};

/**
 * Human document numbers are `PREFIX-YYYY-NNNN`. The prefix is part of the
 * number a supplier or auditor sees, so changing it later breaks references.
 */
export const DOCUMENT_PREFIX = {
  PARTY: 'PTY',
  PURCHASE_ORDER: 'PO',
  GOODS_RECEIPT: 'GRN',
  PURCHASE_RETURN: 'PRT',
  PUT_AWAY: 'PUT',
  DEMAND: 'PD',
};

/**
 * Purchase lines carry a unit the buyer chose (carton, dozen, box, ...).
 * Receiving and every quantity on a line is counted in the product's stock
 * unit, so `unitsPerOrderUnit` converts between the two. A value of 1 means
 * the order is in the stock unit itself.
 */
export const MAX_UNITS_PER_ORDER_UNIT = 100000;

/** List and job ceiling. A delivery month is counted in the database, not loaded whole. */
export const PURCHASING_MAX_PAGE_LIMIT = 100;

export const NOTIFICATION_TYPE = {
  URGENT_ORDER: 'purchase_order_urgent',
  ORDER_SUBMITTED: 'purchase_order_submitted',
  DELIVERY_DUE: 'delivery_due',
  DELIVERY_OVERDUE: 'delivery_overdue',
  DEMAND_STATUS: 'demand_status',
  DEMAND_DUPLICATE: 'demand_duplicate',
  BELOW_MINIMUM: 'reorder_below_minimum',
};

/** How long a notification stays before MongoDB drops it. */
export const NOTIFICATION_TTL_SECONDS = 90 * 24 * 60 * 60;
