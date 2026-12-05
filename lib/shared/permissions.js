/**
 * Shared role permissions (safe for client + server).
 */

const PRODUCT_WRITE_PERMS = [
  'products:read',
  'products:write',
  'categories:read',
  'categories:write',
  'brands:read',
  'brands:write',
  'business-types:read',
  'business-types:write',
  'enquiries:read',
  'upload:write',
  'ai:write',
];

const SALES_PERMS = [
  'products:read',
  'enquiries:read',
  'enquiries:write',
  'sales:catalog:read',
  'sales:buckets:write',
  'sales:collections:read',
  'sales:collections:write',
  'sales:requests:read',
  'sales:requests:write',
];

const INVENTORY_WRITE_PERMS = [
  'products:read',
  'inventory:read',
  'inventory:write',
  'inventory:requests:approve',
  'locations:read',
  'locations:write',
  /**
   * Inventory may raise a purchase requirement for a low item. It cannot
   * review requirements or create orders; purchase users handle that.
   */
  'purchasing:demands:create',
  /**
   * Putting received purchase goods on racks. This is what adds bought stock
   * once receipts hold goods for put-away. It sees the waiting list but no
   * rates; purchasing:rates:read stays separate.
   */
  'inventory:receiving:write',
];

/**
 * Purchasing permissions.
 *
 * Purchase owns buying: parties, drafts, rates, requests, reorder, returns,
 * and reschedule. Receiving is dock-only: read open orders / deliveries and
 * post receipts (plus short-close). Super Admin approves every order through
 * the `*` wildcard; no other role receives purchasing:orders:approve.
 */
const PURCHASING_VIEW_PERMS = [
  'products:read',
  'inventory:read',
  'locations:read',
  'purchasing:parties:read',
  'purchasing:orders:read',
  'purchasing:demands:read',
  'purchasing:demands:review',
  'purchasing:rates:read',
];

const PURCHASING_WRITE_PERMS = [
  ...PURCHASING_VIEW_PERMS,
  'purchasing:parties:write',
  'purchasing:orders:write',
  'purchasing:receipts:write',
  'purchasing:demands:create',
];

/**
 * Sending goods back to a supplier is a purchasing decision, not a receiving
 * one. A return takes stock off the rack and can reopen a closed order, so
 * Receiving can record what arrives but cannot send it back.
 *
 * Super Admin holds it through the `*` wildcard. Short-close stays on
 * purchasing:receipts:write; reschedule has its own permission below.
 */
const PURCHASING_RETURN_PERMS = ['purchasing:returns:write'];

/**
 * Moving a promised delivery date is a buying decision. Receiving can record
 * what arrives but cannot change what the supplier promised.
 *
 * Super Admin holds it through the `*` wildcard. Separate from
 * purchasing:receipts:write so Receiving can receive without rescheduling.
 */
const PURCHASING_DELIVERY_PERMS = ['purchasing:deliveries:manage'];

const PURCHASE_ROLE_PERMS = [
  ...PURCHASING_WRITE_PERMS,
  ...PURCHASING_RETURN_PERMS,
  ...PURCHASING_DELIVERY_PERMS,
];

/**
 * Receiving — dock floor only.
 *
 * Sees supplier name on deliveries (parties:read), opens Deliveries / Orders
 * (orders:read), and posts what arrived (receipts:write). No rates, no PO
 * drafts, no requests/reorder, no returns, no reschedule, no put-away.
 */
const RECEIVING_ROLE_PERMS = [
  'products:read',
  'purchasing:parties:read',
  'purchasing:orders:read',
  'purchasing:receipts:write',
];

export const ROLE_PERMISSIONS = {
  super_admin: ['*'],
  data_entry: PRODUCT_WRITE_PERMS,
  inventory_manager: INVENTORY_WRITE_PERMS,
  sales: [...SALES_PERMS, 'purchasing:demands:create'],
  purchase: PURCHASE_ROLE_PERMS,
  receiving: RECEIVING_ROLE_PERMS,
  viewer: ['products:read', 'enquiries:read'],
};

export function hasPermission(role, permission) {
  if (!role || !permission) return false;
  const perms = ROLE_PERMISSIONS[role] || [];
  return perms.includes('*') || perms.includes(permission);
}

export function hasAnyPermission(role, permissions = []) {
  return permissions.some((p) => hasPermission(role, p));
}

export function canManageUsers(role) {
  return role === 'super_admin';
}

export function canWriteProducts(role) {
  return hasPermission(role, 'products:write');
}

export function canHardDeleteProducts(role) {
  return role === 'super_admin';
}

export function canWriteInventory(role) {
  return hasPermission(role, 'inventory:write');
}

export function canReadInventory(role) {
  return hasPermission(role, 'inventory:read');
}

/** Stock movement ledger — super_admin and inventory_manager only. */
export function canReadStockLedger(role) {
  return role === 'super_admin' || role === 'inventory_manager';
}

/** Inventory gate rules — super_admin and inventory_manager. */
export function canEditInventoryRules(role) {
  return role === 'super_admin' || role === 'inventory_manager';
}

/** System audit log — super_admin only. */
export function canReadAuditLog(role) {
  return role === 'super_admin';
}

/** Categories, brands, and business types — delete restricted to super_admin. */
export function canDeleteTaxonomy(role) {
  return role === 'super_admin';
}

export function canApproveInventoryRequests(role) {
  return hasPermission(role, 'inventory:requests:approve');
}

/**
 * Only Super Admin approves orders. A purchase order does not count as placed
 * until this returns true for the approver, so the server must call this
 * rather than checking a role name in the route.
 */
export function canApprovePurchaseOrders(role) {
  return hasPermission(role, 'purchasing:orders:approve');
}

/** Rates and totals are hidden from roles without this permission. */
export function canReadPurchaseRates(role) {
  return hasPermission(role, 'purchasing:rates:read');
}

export function canReadSalesCatalog(role) {
  return hasPermission(role, 'sales:catalog:read');
}

/** super_admin may delete any location; inventory_manager only when empty. */
export function canDeleteLocation(role, { isEmpty = false } = {}) {
  if (role === 'super_admin') return true;
  if (role === 'inventory_manager') {
    return isEmpty;
  }
  return false;
}
