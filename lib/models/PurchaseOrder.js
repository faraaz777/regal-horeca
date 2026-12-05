/**
 * PurchaseOrder
 *
 * Header of a purchase. Lines live in PurchaseOrderLine so item history,
 * open quantity, and the delivery calendar are indexed reads instead of a
 * scan of every order.
 *
 * Approval is the budget decision. The order counts as placed only after
 * someone records that the supplier was told. Until then it does not move
 * stock, does not appear in price history, and does not make the party a
 * supplier.
 *
 * Party name, GSTIN, and branch are copied onto the header when the order is
 * saved. A later rename of the party must not rewrite a purchase order the
 * supplier has already been sent.
 */

import mongoose from 'mongoose';
import { PURCHASE_ORDER_STATUSES } from '@/lib/shared/purchasingConstants';

const ActorSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, default: '' },
  },
  { _id: false }
);

const PurchaseOrderSchema = new mongoose.Schema(
  {
    poNumber: { type: String, required: true, trim: true, unique: true },
    partyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', required: true },
    partyName: { type: String, default: '' },
    partyCode: { type: String, default: '' },
    partyGstin: { type: String, default: '' },
    partyPhone: { type: String, default: '' },
    /** Branch the goods will be received into. Rack is chosen at receiving. */
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', default: null },
    branchName: { type: String, default: '' },
    status: {
      type: String,
      enum: PURCHASE_ORDER_STATUSES,
      default: 'draft',
    },
    /**
     * Urgent still waits for Super Admin. The flag sorts it first in the
     * approval list and is recorded on the audit entry. Submitting an urgent
     * order notifies Super Admin. It does not skip approval.
     */
    isUrgent: { type: Boolean, default: false },
    notes: { type: String, trim: true, default: '' },
    /** Totals in paise, summed from the lines. Hidden from roles that cannot see rates. */
    subtotalPaise: { type: Number, default: 0, min: 0 },
    gstPaise: { type: Number, default: 0, min: 0 },
    totalPaise: { type: Number, default: 0, min: 0 },
    /** Stock-unit progress, so the list does not load every line. */
    lineCount: { type: Number, default: 0, min: 0 },
    orderedStockQty: { type: Number, default: 0, min: 0 },
    /** Gross: everything ever accepted. Returns do not reduce it. Guards cancel and edit. */
    acceptedStockQty: { type: Number, default: 0, min: 0 },
    /**
     * Sent back to the supplier. Display shows accepted minus this. Orders that
     * had returns before this field existed read 0 until their next change.
     */
    returnedStockQty: { type: Number, default: 0, min: 0 },
    nextDeliveryDate: { type: Date, default: null },
    createdBy: { type: ActorSchema, default: () => ({}) },
    submittedBy: { type: ActorSchema, default: null },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: ActorSchema, default: null },
    approvedAt: { type: Date, default: null },
    /**
     * Set when someone tells the supplier. Distinct from approval: Super Admin
     * may approve a quantity the buyer then places, or may place it themselves.
     */
    placedBy: { type: ActorSchema, default: null },
    placedAt: { type: Date, default: null },
    sendBackComment: { type: String, trim: true, default: '' },
    sendBackBy: { type: ActorSchema, default: null },
    sendBackAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, default: '' },
    cancelledBy: { type: ActorSchema, default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

PurchaseOrderSchema.index({ status: 1, createdAt: -1 });
PurchaseOrderSchema.index({ partyId: 1, createdAt: -1 });
PurchaseOrderSchema.index({ status: 1, isUrgent: -1, createdAt: -1 });
/** Status tabs for one buyer. Super Admin does not use this filter. */
PurchaseOrderSchema.index({ 'createdBy.userId': 1, status: 1 });

const PurchaseOrder =
  mongoose.models.PurchaseOrder || mongoose.model('PurchaseOrder', PurchaseOrderSchema);

export default PurchaseOrder;
