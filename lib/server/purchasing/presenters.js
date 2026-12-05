import 'server-only';

import {
  formatCalendarDate,
  heldOnRacksQty,
  netReceivedQty,
  returnNote,
  waitingQty,
} from '@/lib/shared/purchaseMath';

/**
 * Presenters turn lean documents into the shapes the screens use.
 *
 * Keeping them in one file means a field rename happens in one place. They do
 * not add fields: anything rate-related is added only in services that have
 * already checked `purchasing:rates:read`.
 */

function iso(value) {
  return value ? new Date(value).toISOString() : null;
}

export function toPartySummary(party) {
  return {
    id: String(party._id),
    code: party.code || '',
    name: party.name || '',
    legalName: party.legalName || '',
    gstin: party.gstin || '',
    phone: party.phone || '',
    email: party.email || '',
    isActive: party.isActive !== false,
    lastOrderedAt: iso(party.lastOrderedAt),
    isSupplier: Boolean(party.lastOrderedAt),
  };
}

export function toPartyDetail(party) {
  return {
    ...toPartySummary(party),
    pan: party.pan || '',
    website: party.website || '',
    contacts: (party.contacts || []).map((c) => ({
      id: String(c._id),
      name: c.name || '',
      title: c.title || '',
      phone: c.phone || '',
      email: c.email || '',
    })),
    addresses: (party.addresses || []).map((a) => ({
      id: String(a._id),
      label: a.label || '',
      line: a.line || '',
      city: a.city || '',
      state: a.state || '',
      pincode: a.pincode || '',
    })),
    notes: party.notes || '',
    parentPartyId: party.parentPartyId ? String(party.parentPartyId) : null,
    createdAt: iso(party.createdAt),
    updatedAt: iso(party.updatedAt),
    createdBy: party.createdBy?.name || '',
    updatedBy: party.updatedBy?.name || '',
  };
}

/**
 * `link` is a PartyProduct row with `productId` populated. The product block
 * is trimmed to the fields a buyer needs to recognise the item.
 */
export function toPartyProductRow(link) {
  const product = link.productId && typeof link.productId === 'object' ? link.productId : null;
  return {
    id: String(link._id),
    productId: product ? String(product._id) : String(link.productId),
    productTitle: product?.title || '',
    productSku: product?.sku || '',
    productBarcode: product?.barcode || '',
    productImage: product?.heroImage?.trim() || '',
    stockUnit: product?.stockUnit || 'Pcs',
    supplierItemCode: link.supplierItemCode || '',
    orderUnit: link.orderUnit || 'Pcs',
    unitsPerOrderUnit: link.unitsPerOrderUnit || 1,
    minOrderQty: link.minOrderQty || 0,
    leadTimeDays: link.leadTimeDays || 0,
    isPreferred: Boolean(link.isPreferred),
  };
}

/** Item panel row: which party deals in this product (no rates). */
export function toItemPartyRow(link) {
  const party = link.partyId && typeof link.partyId === 'object' ? link.partyId : null;
  return {
    linkId: String(link._id),
    partyId: party ? String(party._id) : String(link.partyId),
    partyName: party?.name || '',
    partyCode: party?.code || '',
    partyIsActive: party?.isActive !== false,
    lastOrderedAt: iso(party?.lastOrderedAt),
    orderUnit: link.orderUnit || 'Pcs',
    unitsPerOrderUnit: link.unitsPerOrderUnit || 1,
    minOrderQty: link.minOrderQty || 0,
    leadTimeDays: link.leadTimeDays || 0,
    isPreferred: Boolean(link.isPreferred),
  };
}

/**
 * Rates are omitted (null) when the caller does not have purchasing:rates:read.
 * The screen treats null as hidden, which is different from a genuine zero rate.
 */
function money(includeRates, value) {
  if (!includeRates) return null;
  return Number(value) || 0;
}

export function toOrderSummary(order, { includeRates = false } = {}) {
  return {
    id: String(order._id),
    poNumber: order.poNumber || '',
    partyId: order.partyId ? String(order.partyId) : null,
    partyName: order.partyName || '',
    partyCode: order.partyCode || '',
    status: order.status,
    isUrgent: Boolean(order.isUrgent),
    lineCount: order.lineCount || 0,
    orderedStockQty: Number(order.orderedStockQty) || 0,
    acceptedStockQty: Number(order.acceptedStockQty) || 0,
    returnedStockQty: Number(order.returnedStockQty) || 0,
    /** What lists show as "received". Accepted alone ignores goods sent back. */
    netReceivedStockQty: netReceivedQty({
      acceptedQty: order.acceptedStockQty,
      returnedQty: order.returnedStockQty,
    }),
    totalPaise: money(includeRates, order.totalPaise),
    nextDeliveryDate: iso(order.nextDeliveryDate),
    createdAt: iso(order.createdAt),
    submittedAt: iso(order.submittedAt),
    approvedAt: iso(order.approvedAt),
    placedAt: iso(order.placedAt),
    createdBy: order.createdBy?.name || '',
  };
}

export function toOrderLine(line, { includeRates = false } = {}) {
  return {
    id: String(line._id),
    productId: String(line.productId),
    productTitle: line.productTitle || '',
    sku: line.sku || '',
    barcode: line.barcode || '',
    /** Product hero (parent fallback applied in getOrder). Empty when none. */
    image: line.image || '',
    stockUnit: line.stockUnit || 'Pcs',
    orderUnit: line.orderUnit || 'Pcs',
    unitsPerOrderUnit: line.unitsPerOrderUnit || 1,
    orderQty: line.orderQty || 0,
    submittedOrderQty: line.submittedOrderQty || line.orderQty || 0,
    orderedQty: line.orderedQty || 0,
    acceptedQty: line.acceptedQty || 0,
    rejectedQty: line.rejectedQty || 0,
    returnedQty: line.returnedQty || 0,
    replacementQty: line.replacementQty || 0,
    shortClosedQty: line.shortClosedQty || 0,
    expectedQty: line.expectedQty || 0,
    netReceivedQty: netReceivedQty(line),
    /** Accepted and still in receiving, not yet on a rack. */
    waitingQty: waitingQty(line),
    /** On racks because of this line, net of goods sent back from a rack. */
    onRacksQty: heldOnRacksQty(line),
    returnNote: returnNote(line),
    ratePerOrderUnitPaise: money(includeRates, line.ratePerOrderUnitPaise),
    ratePerStockUnitPaise: money(includeRates, line.ratePerStockUnitPaise),
    taxablePaise: money(includeRates, line.taxablePaise),
    gstPaise: money(includeRates, line.gstPaise),
    totalPaise: money(includeRates, line.totalPaise),
    gstPercent: line.gstPercent || 0,
    deliveryDate: formatCalendarDate(line.nextDeliveryDate),
    /** The first promised date, kept when a date is moved. Empty if never moved. */
    originalDeliveryDate: formatCalendarDate(line.originalDeliveryDate),
    rescheduleCount: Number(line.rescheduleCount) || 0,
    isOpen: Boolean(line.isOpen),
    demands: (line.demandAllocations || []).map((row) => ({
      id: String(row.demandId),
      number: row.demandNumber || '',
      qty: Number(row.qty) || 0,
    })),
  };
}

export function toOrderDetail(order, lines, options = {}) {
  const includeRates = Boolean(options.includeRates);
  return {
    ...toOrderSummary(order, { includeRates }),
    partyGstin: order.partyGstin || '',
    partyPhone: order.partyPhone || '',
    branchId: order.branchId ? String(order.branchId) : null,
    branchName: order.branchName || '',
    notes: order.notes || '',
    /**
     * One promised day for the PO (earliest open line under the hood).
     * The form edits this; lines keep nextDeliveryDate for Deliveries.
     */
    expectedDeliveryDate: formatCalendarDate(order.nextDeliveryDate),
    subtotalPaise: money(includeRates, order.subtotalPaise),
    gstPaise: money(includeRates, order.gstPaise),
    sendBackComment: order.sendBackComment || '',
    sendBackBy: order.sendBackBy?.name || '',
    sendBackAt: iso(order.sendBackAt),
    cancelReason: order.cancelReason || '',
    cancelledBy: order.cancelledBy?.name || '',
    cancelledAt: iso(order.cancelledAt),
    createdBy: order.createdBy?.name || '',
    submittedBy: order.submittedBy?.name || '',
    approvedBy: order.approvedBy?.name || '',
    placedBy: order.placedBy?.name || '',
    placedAt: iso(order.placedAt),
    lines: (lines || []).map((line) => toOrderLine(line, { includeRates })),
  };
}

const TIMELINE_LABELS = {
  'purchase_order.create': 'Created the draft',
  'purchase_order.update': 'Updated the order',
  'purchase_order.submit': 'Submitted for approval',
  'purchase_order.send_back': 'Sent the order back',
  'purchase_order.approve': 'Approved the order',
  'purchase_order.place': 'Placed the order with the supplier',
  'purchase_order.revise': 'Changed the order, so it needs approval again',
  'purchase_order.cancel': 'Cancelled the order',
  'purchase_order.receive': 'Received goods',
  'purchase_order.return': 'Returned goods to the supplier',
  'purchase_order.put_away': 'Put received goods on racks',
  'purchase_order.short_close': 'Short-closed a quantity',
  'purchase_order.reschedule': 'Moved a delivery date',
};

export function toGoodsReceipt(receipt) {
  return {
    id: String(receipt._id),
    grnNumber: receipt.grnNumber || '',
    poNumber: receipt.poNumber || '',
    purchaseOrderId: receipt.purchaseOrderId ? String(receipt.purchaseOrderId) : null,
    partyName: receipt.partyName || '',
    branchName: receipt.branchName || '',
    notes: receipt.notes || '',
    receivedBy: receipt.receivedBy?.name || '',
    receivedAt: iso(receipt.receivedAt || receipt.createdAt),
    lines: (receipt.lines || []).map((line) => ({
      lineId: line.purchaseOrderLineId ? String(line.purchaseOrderLineId) : null,
      productId: line.productId ? String(line.productId) : null,
      productTitle: line.productTitle || '',
      sku: line.sku || '',
      stockUnit: line.stockUnit || 'Pcs',
      acceptedQty: line.acceptedQty || 0,
      rejectedQty: line.rejectedQty || 0,
      rejectReason: line.rejectReason || '',
      placements: (line.placements || []).map((placement) => ({
        locationId: String(placement.locationId),
        locationPath: placement.locationPath || '',
        qty: placement.qty || 0,
      })),
    })),
  };
}

export function toPurchaseReturn(row) {
  return {
    id: String(row._id),
    returnNumber: row.returnNumber || '',
    poNumber: row.poNumber || '',
    purchaseOrderId: row.purchaseOrderId ? String(row.purchaseOrderId) : null,
    lineId: row.purchaseOrderLineId ? String(row.purchaseOrderLineId) : null,
    productTitle: row.productTitle || '',
    sku: row.sku || '',
    stockUnit: row.stockUnit || 'Pcs',
    qty: row.qty || 0,
    source: row.source || 'rack',
    locationPath: row.locationPath || '',
    reason: row.reason || '',
    replacementExpected: Boolean(row.replacementExpected),
    returnedBy: row.returnedBy?.name || '',
    returnedAt: iso(row.returnedAt || row.createdAt),
  };
}

export function toTimelineEntry(entry) {
  return {
    id: String(entry._id),
    action: entry.action,
    label: TIMELINE_LABELS[entry.action] || entry.action,
    actorName: entry.metadata?.actorName || '',
    actorRole: entry.actorRole || '',
    comment: entry.metadata?.comment || '',
    at: iso(entry.createdAt),
  };
}

export function toPutAway(row) {
  return {
    id: String(row._id),
    putAwayNumber: row.putAwayNumber || '',
    poNumber: row.poNumber || '',
    purchaseOrderId: row.purchaseOrderId ? String(row.purchaseOrderId) : null,
    lineId: row.purchaseOrderLineId ? String(row.purchaseOrderLineId) : null,
    productTitle: row.productTitle || '',
    sku: row.sku || '',
    stockUnit: row.stockUnit || 'Pcs',
    qty: row.qty || 0,
    placements: (row.placements || []).map((placement) => ({
      locationId: String(placement.locationId),
      locationPath: placement.locationPath || '',
      qty: placement.qty || 0,
    })),
    putBy: row.putBy?.name || '',
    putAt: iso(row.putAt || row.createdAt),
  };
}

/** One waiting-list row for inventory. Carries no rates. */
export function toWaitingRow(row) {
  return {
    lineId: String(row._id),
    purchaseOrderId: String(row.purchaseOrderId),
    poNumber: row.poNumber || '',
    partyName: row.partyName || '',
    branchId: row.branchId ? String(row.branchId) : null,
    branchName: row.branchName || '',
    productId: String(row.productId),
    productTitle: row.productTitle || '',
    sku: row.sku || '',
    image: row.image || '',
    stockUnit: row.stockUnit || 'Pcs',
    waitingQty: row.waitingQty || 0,
    waitingSince: iso(row.updatedAt),
  };
}
