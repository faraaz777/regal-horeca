/**
 * PurchasePutAway
 *
 * Inventory moving goods from the receiving floor onto racks. This is the
 * point where bought stock enters inventory once receipts hold goods for
 * put-away. One row is one line of one order, split over one or more racks.
 *
 * Written once. `clientRequestId` makes a double click or a retry return the
 * first put-away instead of stocking the goods twice.
 * Quantities are in the product's stock unit.
 */

import mongoose from 'mongoose';

const ActorSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, default: '' },
  },
  { _id: false }
);

const PlacementSchema = new mongoose.Schema(
  {
    locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true },
    locationPath: { type: String, default: '' },
    qty: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const PurchasePutAwaySchema = new mongoose.Schema(
  {
    putAwayNumber: { type: String, required: true, unique: true, trim: true },
    clientRequestId: { type: String, required: true, unique: true, trim: true },
    purchaseOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true },
    purchaseOrderLineId: { type: mongoose.Schema.Types.ObjectId, required: true },
    poNumber: { type: String, default: '' },
    partyName: { type: String, default: '' },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', default: null },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productTitle: { type: String, default: '' },
    sku: { type: String, default: '' },
    stockUnit: { type: String, default: 'Pcs' },
    qty: { type: Number, required: true, min: 1 },
    placements: { type: [PlacementSchema], default: [] },
    putBy: { type: ActorSchema, default: null },
    putAt: { type: Date, default: null },
  },
  { timestamps: true }
);

PurchasePutAwaySchema.index({ purchaseOrderId: 1, createdAt: -1 });
PurchasePutAwaySchema.index({ purchaseOrderLineId: 1, createdAt: -1 });

const PurchasePutAway =
  mongoose.models.PurchasePutAway || mongoose.model('PurchasePutAway', PurchasePutAwaySchema);

export default PurchasePutAway;
