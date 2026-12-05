/**
 * PurchaseOrderLine
 *
 * One item on a purchase order. Kept apart from the header so "what did we
 * pay for this item" and "what is still due this week" are index reads.
 *
 * Quantities named `*Qty` except `orderQty` are in the product's stock unit.
 * `orderQty` is what the buyer typed, in `orderUnit` (cartons, dozens, pieces).
 * `unitsPerOrderUnit` converts: 10 cartons of 12 is orderedQty 120.
 *
 * `orderedAt` is set when the order is placed with the supplier and cleared
 * if that placement is withdrawn. Price history reads `orderedAt`, so an
 * approved-but-not-placed order cannot appear as a rate we actually paid.
 *
 * `submittedOrderQty` is what the buyer asked for, in the order unit. Super
 * Admin may change `orderQty` while approving. The asked quantity stays.
 *
 * `expectedQty` is still-to-come. `isOpen` is true only on a placed order that
 * still expects something, which is what the calendar and the reorder list use.
 */

import mongoose from 'mongoose';
import { STOCK_UNITS } from '@/lib/shared/inventoryConstants';
import { MAX_UNITS_PER_ORDER_UNIT } from '@/lib/shared/purchasingConstants';

const AllocationSchema = new mongoose.Schema(
  {
    demandId: { type: mongoose.Schema.Types.ObjectId, required: true },
    demandNumber: { type: String, default: '' },
    /** Stock units of the requirement this line still covers. */
    qty: { type: Number, required: true, min: 0 },
    /** How much of that cover has been accepted and not sent back for good. */
    receivedQty: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const PurchaseOrderLineSchema = new mongoose.Schema(
  {
    purchaseOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PurchaseOrder',
      required: true,
      index: true,
    },
    partyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', required: true },
    partyName: { type: String, default: '' },
    poNumber: { type: String, default: '' },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productTitle: { type: String, default: '' },
    sku: { type: String, default: '' },
    barcode: { type: String, default: '' },
    stockUnit: { type: String, default: 'Pcs' },
    orderUnit: { type: String, enum: STOCK_UNITS, default: 'Pcs' },
    unitsPerOrderUnit: {
      type: Number,
      default: 1,
      min: 1,
      max: MAX_UNITS_PER_ORDER_UNIT,
    },
    orderQty: { type: Number, required: true, min: 1 },
    /** Order-unit quantity at submit. 0 means this line predates the field. */
    submittedOrderQty: { type: Number, default: 0, min: 0 },
    ratePerOrderUnitPaise: { type: Number, required: true, min: 0 },
    ratePerStockUnitPaise: { type: Number, required: true, min: 0 },
    /** Copied from the product at save time. A later GST edit does not rewrite the order. */
    gstPercent: { type: Number, default: 0, min: 0, max: 100 },
    taxablePaise: { type: Number, default: 0, min: 0 },
    gstPaise: { type: Number, default: 0, min: 0 },
    totalPaise: { type: Number, default: 0, min: 0 },
    orderedQty: { type: Number, required: true, min: 1 },
    acceptedQty: { type: Number, default: 0, min: 0 },
    rejectedQty: { type: Number, default: 0, min: 0 },
    returnedQty: { type: Number, default: 0, min: 0 },
    /**
     * Quantity on racks because of this line. No default on purpose: a line
     * received before the receiving/put-away split has no value, and the
     * helpers in purchaseMath read that as "all accepted goods were stocked
     * at receipt". A default of 0 would list every old receipt as waiting.
     */
    takenQty: { type: Number, min: 0 },
    /**
     * Accepted, not returned, not yet on a rack. Stored (and kept equal to
     * accepted - returned - taken by refreshProgress and put-away) so the
     * inventory waiting list is an index read, not a scan of every line.
     */
    waitingQty: { type: Number, min: 0 },
    replacementQty: { type: Number, default: 0, min: 0 },
    shortClosedQty: { type: Number, default: 0, min: 0 },
    expectedQty: { type: Number, default: 0, min: 0 },
    originalDeliveryDate: { type: Date, default: null },
    nextDeliveryDate: { type: Date, default: null },
    rescheduleCount: { type: Number, default: 0, min: 0 },
    /** Filled when a requirement is split onto this line. */
    demandAllocations: { type: [AllocationSchema], default: [] },
    isOpen: { type: Boolean, default: false },
    orderedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

/** Item history, newest approved purchase first. */
PurchaseOrderLineSchema.index({ productId: 1, orderedAt: -1 });
/** One party's price for one item. */
PurchaseOrderLineSchema.index({ partyId: 1, productId: 1, orderedAt: -1 });
/** Delivery calendar: open lines by date. */
PurchaseOrderLineSchema.index({ isOpen: 1, nextDeliveryDate: 1 });
/** Reorder list: what is already on order for an item. */
PurchaseOrderLineSchema.index({ isOpen: 1, productId: 1 });
/** Which requirement a line covers, so a cancel can release it without a scan of every request. */
PurchaseOrderLineSchema.index({ 'demandAllocations.demandId': 1 });
PurchaseOrderLineSchema.index({ sku: 1 });
/** Inventory waiting list: only lines with goods waiting, oldest first. */
PurchaseOrderLineSchema.index(
  { updatedAt: 1 },
  { name: 'waiting_for_putaway', partialFilterExpression: { waitingQty: { $gt: 0 } } }
);
/** Reorder "on order": goods waiting for a rack, summed per item. */
PurchaseOrderLineSchema.index(
  { productId: 1 },
  { name: 'waiting_by_product', partialFilterExpression: { waitingQty: { $gt: 0 } } }
);

const PurchaseOrderLine =
  mongoose.models.PurchaseOrderLine ||
  mongoose.model('PurchaseOrderLine', PurchaseOrderLineSchema);

export default PurchaseOrderLine;
