/**
 * PurchaseReturn
 *
 * Goods sent back to the party from a rack. `replacementExpected` means the
 * order is owed that quantity again; without it the return only removes stock.
 *
 * Posted once. `clientRequestId` stops a retry from removing the stock twice.
 * Quantity is in the product's stock unit.
 */

import mongoose from 'mongoose';

const ActorSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, default: '' },
  },
  { _id: false }
);

const PurchaseReturnSchema = new mongoose.Schema(
  {
    returnNumber: { type: String, required: true, unique: true, trim: true },
    clientRequestId: { type: String, required: true, unique: true, trim: true },
    purchaseOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PurchaseOrder',
      required: true,
    },
    purchaseOrderLineId: { type: mongoose.Schema.Types.ObjectId, required: true },
    poNumber: { type: String, default: '' },
    partyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', default: null },
    partyName: { type: String, default: '' },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productTitle: { type: String, default: '' },
    sku: { type: String, default: '' },
    stockUnit: { type: String, default: 'Pcs' },
    qty: { type: Number, required: true, min: 1 },
    /**
     * Empty when the goods were still waiting in receiving. Nothing was on a
     * rack, so no stock moved.
     */
    locationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', default: null },
    locationPath: { type: String, default: '' },
    /** `rack` took stock off a rack. `receiving` sent back goods not yet put away. */
    source: { type: String, enum: ['rack', 'receiving'], default: 'rack' },
    reason: { type: String, trim: true, default: '' },
    replacementExpected: { type: Boolean, required: true },
    returnedBy: { type: ActorSchema, default: null },
    returnedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

PurchaseReturnSchema.index({ purchaseOrderId: 1, createdAt: -1 });
PurchaseReturnSchema.index({ purchaseOrderLineId: 1, createdAt: -1 });

const PurchaseReturn =
  mongoose.models.PurchaseReturn || mongoose.model('PurchaseReturn', PurchaseReturnSchema);

export default PurchaseReturn;
